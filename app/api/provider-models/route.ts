import { NextResponse } from "next/server";

type Provider = "openai" | "anthropic" | "openrouter" | "gemini";
type ModelOption = { id: string; name: string; detail?: string };

function readableError(provider: string, status: number, message = "") {
  if (status === 400) return `${provider} could not read that key or request.`;
  if (status === 401) return `${provider} rejected this API key. Check it and paste it again.`;
  if (status === 403) return `${provider} says this key does not have permission to list models.`;
  if (status === 429) return `${provider} is rate-limiting this key. Wait a moment and try again.`;
  return message || `${provider} could not load the model list (${status}).`;
}

async function responseError(response: Response, provider: string) {
  try {
    const body = await response.json();
    return readableError(provider, response.status, body.error?.message || body.message || "");
  } catch {
    return readableError(provider, response.status);
  }
}

function sortModels(models: ModelOption[]) {
  return models
    .filter((model, index, values) => model.id && values.findIndex((item) => item.id === model.id) === index)
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
}

async function listOpenAi(apiKey: string, signal: AbortSignal) {
  const response = await fetch("https://api.openai.com/v1/models", {
    signal,
    headers: { Authorization: `Bearer ${apiKey}` },
  });
  if (!response.ok) throw new Error(await responseError(response, "OpenAI"));
  const body = await response.json();
  const all: ModelOption[] = (body.data || []).map((item: { id?: string; owned_by?: string }) => ({
    id: String(item.id || ""),
    name: String(item.id || ""),
    detail: item.owned_by ? `Owner: ${item.owned_by}` : undefined,
  }));
  const textModels = all.filter((item) => /^(gpt-|chatgpt-|o\d)/i.test(item.id)
    && !/(audio|realtime|transcri|tts|image|embedding|search|moderation|computer-use)/i.test(item.id));
  return sortModels(textModels.length ? textModels : all);
}

async function listAnthropic(apiKey: string, signal: AbortSignal) {
  const response = await fetch("https://api.anthropic.com/v1/models?limit=1000", {
    signal,
    headers: { "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
  });
  if (!response.ok) throw new Error(await responseError(response, "Anthropic"));
  const body = await response.json();
  return sortModels((body.data || []).map((item: { id?: string; display_name?: string; created_at?: string }) => ({
    id: String(item.id || ""),
    name: String(item.display_name || item.id || ""),
    detail: item.created_at ? `Released ${String(item.created_at).slice(0, 10)}` : undefined,
  })));
}

async function listOpenRouter(apiKey: string, signal: AbortSignal) {
  const response = await fetch("https://openrouter.ai/api/v1/models/user", {
    signal,
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "HTTP-Referer": "https://openmcpui.netlify.app",
      "X-Title": "OpenMCP UI",
    },
  });
  if (!response.ok) throw new Error(await responseError(response, "OpenRouter"));
  const body = await response.json();
  return sortModels((body.data || [])
    .filter((item: { architecture?: { output_modalities?: string[] } }) =>
      !item.architecture?.output_modalities || item.architecture.output_modalities.includes("text"))
    .map((item: { id?: string; name?: string; context_length?: number; pricing?: { prompt?: string; completion?: string } }) => {
      const free = Number(item.pricing?.prompt || 0) === 0 && Number(item.pricing?.completion || 0) === 0;
      const context = item.context_length ? `${Math.round(item.context_length / 1000)}K context` : "";
      return {
        id: String(item.id || ""),
        name: String(item.name || item.id || ""),
        detail: [free ? "Free" : "Paid", context].filter(Boolean).join(" · "),
      };
    }));
}

async function listGemini(apiKey: string, signal: AbortSignal) {
  const response = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000", {
    signal,
    headers: { "x-goog-api-key": apiKey },
  });
  if (!response.ok) throw new Error(await responseError(response, "Gemini"));
  const body = await response.json();
  return sortModels((body.models || [])
    .filter((item: { supportedGenerationMethods?: string[] }) =>
      item.supportedGenerationMethods?.includes("generateContent"))
    .map((item: { name?: string; displayName?: string; inputTokenLimit?: number }) => ({
      id: String(item.name || "").replace(/^models\//, ""),
      name: String(item.displayName || item.name || "").replace(/^models\//, ""),
      detail: item.inputTokenLimit ? `${Math.round(item.inputTokenLimit / 1000)}K input context` : undefined,
    })));
}

export async function POST(request: Request) {
  let body: { provider?: unknown; apiKey?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid model-list request." }, { status: 400 });
  }

  const provider = String(body.provider || "") as Provider;
  const apiKey = String(body.apiKey || "").trim();
  if (!(["openai", "anthropic", "openrouter", "gemini"] as string[]).includes(provider)) {
    return NextResponse.json({ error: "Choose a supported AI provider." }, { status: 400 });
  }
  if (!apiKey) return NextResponse.json({ error: "Paste an API key to load models." }, { status: 400 });

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  try {
    const models = provider === "openai"
      ? await listOpenAi(apiKey, controller.signal)
      : provider === "anthropic"
        ? await listAnthropic(apiKey, controller.signal)
        : provider === "openrouter"
          ? await listOpenRouter(apiKey, controller.signal)
          : await listGemini(apiKey, controller.signal);
    if (!models.length) throw new Error("This key is valid, but no text-generation models were returned.");
    return NextResponse.json({ provider, models }, {
      headers: { "Cache-Control": "no-store, max-age=0" },
    });
  } catch (caught) {
    const message = caught instanceof Error
      ? caught.name === "AbortError" ? "The provider took too long to return its model list." : caught.message
      : "Could not load the model list.";
    return NextResponse.json({ error: message }, {
      status: 502,
      headers: { "Cache-Control": "no-store, max-age=0" },
    });
  } finally {
    clearTimeout(timeout);
  }
}
