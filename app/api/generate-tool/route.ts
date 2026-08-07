import { NextResponse } from "next/server";

const operations = new Set([
  "echo",
  "uppercase",
  "lowercase",
  "reverse",
  "word_count",
  "slugify",
  "extract_numbers",
  "calculate",
  "template",
  "rainfall_lookup",
  "route_estimate",
]);

type InputType = "string" | "number" | "boolean";
type GeneratedArgument = {
  name: string;
  type: InputType;
  description: string;
  placeholder: string;
  required: boolean;
};
type GeneratedTool = {
  name: string;
  description: string;
  argument: string;
  arguments: GeneratedArgument[];
  operation: string;
  template: string;
  sampleInput: string;
  logicSummary: string;
  capabilityNote?: string;
  generationNote?: string;
};

type RequestBody = {
  toolName?: unknown;
  intent?: unknown;
  provider?: unknown;
  apiKey?: unknown;
  model?: unknown;
  inputs?: unknown;
};

function safeName(value: unknown, fallback = "generated_tool", max = 64) {
  const name = String(value || fallback).replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, max);
  return name || fallback;
}

function summary(operation: string) {
  const labels: Record<string, string> = {
    echo: "Returns the input as typed.",
    uppercase: "Converts the input text to uppercase.",
    lowercase: "Converts the input text to lowercase.",
    reverse: "Reverses the input text.",
    word_count: "Counts the words in the input text.",
    slugify: "Converts text into a clean URL slug.",
    extract_numbers: "Extracts every number found in the input.",
    calculate: "Safely evaluates a basic arithmetic expression.",
    template: "Places the input into a generated response template.",
    rainfall_lookup: "Looks up current precipitation and today’s rainfall total for one place.",
    route_estimate: "Geocodes two places or coordinates and returns a real driving-route distance and estimated duration.",
  };
  return labels[operation] || labels.echo;
}

function normalizeArgument(item: Partial<GeneratedArgument>, fallbackName = "input"): GeneratedArgument {
  const type = (["string", "number", "boolean"] as string[]).includes(String(item.type))
    ? String(item.type) as InputType
    : "string";
  return {
    name: safeName(item.name, fallbackName, 48),
    type,
    description: String(item.description || "Tool input").slice(0, 120),
    placeholder: String(item.placeholder || (type === "number" ? "42" : type === "boolean" ? "true" : "Enter a value")).slice(0, 100),
    required: item.required !== false,
  };
}

function requestedArguments(value: unknown) {
  if (!Array.isArray(value)) return [];
  return value
    .map((item, index) => normalizeArgument(item && typeof item === "object" ? item : {}, `input_${index + 1}`))
    .filter((item, index, values) => values.findIndex((candidate) => candidate.name === item.name) === index)
    .slice(0, 4);
}

function operationArguments(operation: string, raw: Partial<GeneratedTool>, requested: GeneratedArgument[] = []) {
  if (requested.length) return requested;
  if (operation === "route_estimate") {
    return [
      normalizeArgument({ name: "origin", description: "Starting place or latitude,longitude", placeholder: "Mumbai" }),
      normalizeArgument({ name: "destination", description: "Destination place or latitude,longitude", placeholder: "Pune" }),
    ];
  }
  if (operation === "rainfall_lookup") return [normalizeArgument({ name: "location", description: "City or place to check", placeholder: "Bengaluru" })];
  if (operation === "calculate") return [normalizeArgument({ name: "expression", description: "Arithmetic expression", placeholder: "(48 + 12) * 3" })];
  const supplied = Array.isArray(raw.arguments)
    ? raw.arguments
      .map((item) => normalizeArgument(item, "input"))
      .filter((item, index, values) => values.findIndex((candidate) => candidate.name === item.name) === index)
      .slice(0, 4)
    : [];
  if (supplied.length) return supplied;
  return [normalizeArgument({ name: safeName(raw.argument, "text", 48), description: "Value passed to the tool" }, "text")];
}

function sampleText(value: unknown, args: GeneratedArgument[], fallback: string) {
  if (typeof value === "string" && value.trim() && value !== "[object Object]") return value.slice(0, 180);
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const entries = Object.entries(value as Record<string, unknown>)
      .slice(0, 4)
      .map(([name, entry]) => `${name}: ${String(entry)}`);
    if (entries.length) return entries.join(", ").slice(0, 180);
  }
  if (args.length) return args.map((item) => `${item.name}: ${item.placeholder}`).join(", ").slice(0, 180);
  return fallback;
}

function normalize(raw: Partial<GeneratedTool>, toolName: string, intent: string, requested: GeneratedArgument[] = []): GeneratedTool {
  const modelOperation = operations.has(String(raw.operation)) ? String(raw.operation) : "echo";
  const operation = modelOperation === "route_estimate" && requested.length === 1
    ? /rain|rainfall|precipitation/i.test(intent) ? "rainfall_lookup" : "echo"
    : modelOperation;
  const args = operationArguments(operation, raw, requested);
  const samples: Record<string, string> = {
    calculate: "(48 + 12) * 3",
    slugify: "My first MCP tool",
    word_count: "MCP makes tool connections easier",
    extract_numbers: "Order 42 has 3 items",
    reverse: "OpenMCP",
    uppercase: "make this loud",
    lowercase: "MAKE THIS QUIET",
    template: "Manish",
    rainfall_lookup: "location: Bengaluru",
    route_estimate: "19.0760,72.8777 → 18.5204,73.8567",
    echo: "Hello from my tool",
  };
  return {
    name: safeName(raw.name || toolName),
    description: String(raw.description || intent || "A generated MCP tool").slice(0, 220),
    argument: args[0].name,
    arguments: args,
    operation,
    template: String(raw.template || (operation === "template" ? "Hello, {input}!" : "{input}")).slice(0, 220),
    sampleInput: sampleText(raw.sampleInput, args, samples[operation] || samples.echo),
    logicSummary: summary(operation),
    capabilityNote: operation === "route_estimate"
      ? "This uses live public map services for a current route estimate. Traffic-adjusted ETAs require a separate commercial traffic-data API key."
      : operation === "rainfall_lookup"
        ? "This uses live public weather data. Current precipitation is the preceding-hour amount; today’s total is a forecast."
        : undefined,
    generationNote: modelOperation === "route_estimate" && requested.length === 1
      ? "The model suggested a two-place route tool, but your one-input design was kept exactly as requested."
      : raw.generationNote,
  };
}

function infer(toolName: string, intent: string, requested: GeneratedArgument[] = []): GeneratedTool {
  const lower = intent.toLowerCase();
  let operation = "echo";
  if (/rain|rainfall|precipitation/.test(lower)) operation = "rainfall_lookup";
  else if (/traffic|driv(?:e|ing)|route|direction|travel time|two coordinates?/.test(lower)) operation = "route_estimate";
  else if (/upper|capital|loud/.test(lower)) operation = "uppercase";
  else if (/lower|small case|quiet/.test(lower)) operation = "lowercase";
  else if (/reverse|backward/.test(lower)) operation = "reverse";
  else if (/word.*count|count.*word/.test(lower)) operation = "word_count";
  else if (/slug|url[- ]?friendly/.test(lower)) operation = "slugify";
  else if (/extract.*number|find.*number|numbers? from/.test(lower)) operation = "extract_numbers";
  else if (/calculat|arithmetic|math|expression/.test(lower)) operation = "calculate";
  else if (/greet|welcome|hello|template|message/.test(lower)) operation = "template";
  return normalize({ operation }, toolName, intent, requested);
}

function parseModelTool(text: string, toolName: string, intent: string, requested: GeneratedArgument[] = []) {
  const candidates = [
    ...Array.from(text.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi), (match) => match[1]),
    ...Array.from(text.matchAll(/\{[\s\S]*?\}(?=\s*$|\s*```)/g), (match) => match[0]),
  ];
  const first = text.indexOf("{");
  const last = text.lastIndexOf("}");
  if (first >= 0 && last > first) candidates.push(text.slice(first, last + 1));
  for (const candidate of candidates) {
    try {
      return normalize(JSON.parse(candidate), toolName, intent, requested);
    } catch {
      // Try the next JSON-looking block.
    }
  }
  return normalize({
    ...infer(toolName, intent, requested),
    generationNote: "The model replied, but its format needed a safe automatic repair before the tool could run.",
  }, toolName, intent, requested);
}

const contract = `You generate safe MCP tool definitions, never arbitrary code. Return only JSON with keys: name, description, arguments, operation, template, sampleInput. arguments is an array of objects with name, type, description, placeholder, and required. type must be string, number, or boolean. operation MUST be one of: echo, uppercase, lowercase, reverse, word_count, slugify, extract_numbers, calculate, template, rainfall_lookup, route_estimate. Use rainfall_lookup for rain, rainfall, or precipitation requests; it receives one location. Use route_estimate only for routing, driving time, traffic, directions, or two-coordinate requests; it receives origin and destination. Never replace the user-provided input design. Pick the closest useful operation. For template, include {input} exactly once. Do not add storage, shell commands, secrets, arbitrary network URLs, or executable code.`;

function pause(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function providerError(provider: string, status: number, message: string) {
  if (status === 400) return message || `${provider} could not use that model for this request.`;
  if (status === 401) return `${provider} rejected the API key. Check that it is active and try again.`;
  if (status === 402) return `${provider} says this account has insufficient credits.`;
  if (status === 403) return `${provider} blocked this request or the key lacks permission.`;
  if (status === 404) return `${provider} could not find that model ID.`;
  if (status === 408 || status === 504) return `${provider} timed out before generation completed.`;
  if (status === 429) return `${provider} rate-limited the request. Wait briefly and try again.`;
  if (status === 502 || status === 503) return `${provider} or the selected model is temporarily unavailable.`;
  return message || `${provider} returned an error (${status}).`;
}

async function errorMessage(response: Response, provider: string) {
  try {
    const data = await response.json();
    return providerError(provider, response.status, data.error?.message || data.message || "");
  } catch {
    return providerError(provider, response.status, "");
  }
}

async function consumeSse(response: Response, onPayload: (payload: Record<string, unknown>) => void) {
  const reader = response.body?.getReader();
  if (!reader) throw new Error("The provider returned no stream.");
  const decoder = new TextDecoder();
  let buffer = "";
  const handleBlock = (block: string) => {
    const data = block.split(/\r?\n/)
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trimStart())
      .join("\n");
    if (!data || data === "[DONE]") return;
    try {
      onPayload(JSON.parse(data));
    } catch {
      // Ignore provider keep-alives and non-JSON comments.
    }
  };
  while (true) {
    const { value, done } = await reader.read();
    buffer += decoder.decode(value || new Uint8Array(), { stream: !done });
    const blocks = buffer.split(/\r?\n\r?\n/);
    buffer = blocks.pop() || "";
    for (const block of blocks) handleBlock(block);
    if (done) break;
  }
  if (buffer.trim()) handleBlock(buffer);
}

async function streamOpenAiCompatible(
  endpoint: string,
  provider: "OpenAI" | "OpenRouter",
  model: string,
  apiKey: string,
  userPrompt: string,
  signal: AbortSignal,
  onToken: (token: string) => void,
) {
  const isRouter = provider === "OpenRouter";
  if (isRouter) {
    const modelPath = model.split("/").map(encodeURIComponent).join("/");
    const modelResponse = await fetch(`https://openrouter.ai/api/v1/model/${modelPath}`, { signal });
    if (!modelResponse.ok) throw new Error(providerError(provider, modelResponse.status, ""));
  }
  const response = await fetch(endpoint, {
    method: "POST",
    signal,
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      ...(isRouter ? { "HTTP-Referer": "https://openmcpui.netlify.app", "X-Title": "OpenMCP UI" } : {}),
    },
    body: JSON.stringify({
      model,
      messages: [{ role: "system", content: contract }, { role: "user", content: userPrompt }],
      stream: true,
      ...(isRouter ? { max_tokens: 500, reasoning: { effort: "none", exclude: true } } : { max_completion_tokens: 500 }),
    }),
  });
  if (!response.ok) throw new Error(await errorMessage(response, provider));
  let text = "";
  await consumeSse(response, (payload) => {
    const error = payload.error as { message?: string; code?: number } | undefined;
    if (error) throw new Error(providerError(provider, Number(error.code || 500), error.message || ""));
    const choices = payload.choices as { delta?: { content?: string } }[] | undefined;
    const token = choices?.[0]?.delta?.content || "";
    if (token) {
      text += token;
      onToken(token);
    }
  });
  return text;
}

async function streamAnthropic(
  model: string,
  apiKey: string,
  userPrompt: string,
  signal: AbortSignal,
  onToken: (token: string) => void,
) {
  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    signal,
    headers: { "x-api-key": apiKey, "anthropic-version": "2023-06-01", "Content-Type": "application/json" },
    body: JSON.stringify({ model, max_tokens: 500, stream: true, system: contract, messages: [{ role: "user", content: userPrompt }] }),
  });
  if (!response.ok) throw new Error(await errorMessage(response, "Anthropic"));
  let text = "";
  await consumeSse(response, (payload) => {
    const error = payload.error as { message?: string } | undefined;
    if (error) throw new Error(error.message || "Anthropic stopped the stream.");
    const delta = payload.delta as { type?: string; text?: string } | undefined;
    if (delta?.type === "text_delta" && delta.text) {
      text += delta.text;
      onToken(delta.text);
    }
  });
  return text;
}

async function streamGemini(
  model: string,
  apiKey: string,
  userPrompt: string,
  signal: AbortSignal,
  onToken: (token: string) => void,
) {
  const modelId = model.replace(/^models\//, "");
  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelId)}:streamGenerateContent?alt=sse`, {
    method: "POST",
    signal,
    headers: { "x-goog-api-key": apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: contract }] },
      contents: [{ role: "user", parts: [{ text: userPrompt }] }],
      generationConfig: { maxOutputTokens: 500, responseMimeType: "application/json" },
    }),
  });
  if (!response.ok) throw new Error(await errorMessage(response, "Gemini"));
  let text = "";
  await consumeSse(response, (payload) => {
    const error = payload.error as { message?: string; code?: number } | undefined;
    if (error) throw new Error(providerError("Gemini", Number(error.code || 500), error.message || ""));
    const candidates = payload.candidates as { content?: { parts?: { text?: string }[] } }[] | undefined;
    const token = candidates?.[0]?.content?.parts?.map((part) => part.text || "").join("") || "";
    if (token) {
      text += token;
      onToken(token);
    }
  });
  return text;
}

export async function POST(request: Request) {
  let body: RequestBody;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid generation request." }, { status: 400 });
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      };
      const toolName = safeName(body.toolName);
      const intent = String(body.intent || "").slice(0, 1200);
      const provider = String(body.provider || "demo");
      const model = String(body.model || "").trim();
      const apiKey = String(body.apiKey || "").trim();
      const requestedInputs = requestedArguments(body.inputs);
      const abortController = new AbortController();
      const timeout = setTimeout(() => abortController.abort(), 50_000);

      try {
        if (!intent) throw new Error("Describe what the tool should do.");
        send("status", { message: "Request received. Your key stays inside this one request." });

        if (provider === "demo") {
          await pause(250);
          send("status", { message: "Reading the tool description…" });
          await pause(350);
          send("status", { message: "Matching it to safe runnable logic…" });
          await pause(350);
          const tool = infer(toolName, intent, requestedInputs);
          send("status", { message: "Validating the inputs and output…" });
          await pause(250);
          send("result", { tool });
          return;
        }

        if (!apiKey || !model) throw new Error("Model ID and API key are required for this provider.");
        const label = provider === "openrouter" ? "OpenRouter" : provider === "anthropic" ? "Anthropic" : provider === "gemini" ? "Gemini" : "OpenAI";
        send("status", { message: provider === "openrouter" ? `Checking OpenRouter model “${model}”…` : `Connecting to ${label}…` });
        const userPrompt = `Tool name: ${toolName}\nWhat it should do: ${intent}\nRequired input design: ${JSON.stringify(requestedInputs)}`;
        const onToken = (text: string) => send("token", { text });
        let text = "";
        if (provider === "anthropic") {
          send("status", { message: "Model connected. Streaming its definition now…" });
          text = await streamAnthropic(model, apiKey, userPrompt, abortController.signal, onToken);
        } else if (provider === "gemini") {
          send("status", { message: "Gemini connected. Streaming its definition now…" });
          text = await streamGemini(model, apiKey, userPrompt, abortController.signal, onToken);
        } else {
          text = await streamOpenAiCompatible(
            provider === "openrouter" ? "https://openrouter.ai/api/v1/chat/completions" : "https://api.openai.com/v1/chat/completions",
            provider === "openrouter" ? "OpenRouter" : "OpenAI",
            model,
            apiKey,
            userPrompt,
            abortController.signal,
            onToken,
          );
        }
        if (!text.trim()) throw new Error(`${label} returned an empty response.`);
        send("status", { message: "Model response received. Validating the safe tool definition…" });
        const tool = parseModelTool(text, toolName, intent, requestedInputs);
        send("status", { message: "Safe runnable tool ready." });
        send("result", { tool });
      } catch (caught) {
        const message = caught instanceof Error
          ? caught.name === "AbortError" ? "Generation took too long and was stopped after 50 seconds. Try a faster model." : caught.message
          : "Tool generation failed";
        send("error", { message });
      } finally {
        clearTimeout(timeout);
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-store, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
