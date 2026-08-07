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
]);

type GeneratedTool = {
  name: string;
  description: string;
  argument: string;
  operation: string;
  template: string;
  sampleInput: string;
  logicSummary: string;
};

function safeName(value: unknown) {
  const name = String(value || "generated_tool").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 64);
  return name || "generated_tool";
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
  };
  return labels[operation] || labels.echo;
}

function normalize(raw: Partial<GeneratedTool>, toolName: string, intent: string): GeneratedTool {
  const operation = operations.has(String(raw.operation)) ? String(raw.operation) : "echo";
  const argument = /^[a-zA-Z0-9_]{1,48}$/.test(String(raw.argument || ""))
    ? String(raw.argument)
    : operation === "calculate"
      ? "expression"
      : "text";
  const samples: Record<string, string> = {
    calculate: "(48 + 12) * 3",
    slugify: "My first MCP tool",
    word_count: "MCP makes tool connections easier",
    extract_numbers: "Order 42 has 3 items",
    reverse: "OpenMCP",
    uppercase: "make this loud",
    lowercase: "MAKE THIS QUIET",
    template: "Manish",
    echo: "Hello from my tool",
  };
  return {
    name: safeName(raw.name || toolName),
    description: String(raw.description || intent || "A generated MCP tool").slice(0, 220),
    argument,
    operation,
    template: String(raw.template || (operation === "template" ? "Hello, {input}!" : "{input}")).slice(0, 220),
    sampleInput: String(raw.sampleInput || samples[operation] || samples.echo).slice(0, 180),
    logicSummary: summary(operation),
  };
}

function infer(toolName: string, intent: string): GeneratedTool {
  const lower = intent.toLowerCase();
  let operation = "echo";
  if (/upper|capital|loud/.test(lower)) operation = "uppercase";
  else if (/lower|small case|quiet/.test(lower)) operation = "lowercase";
  else if (/reverse|backward/.test(lower)) operation = "reverse";
  else if (/word.*count|count.*word/.test(lower)) operation = "word_count";
  else if (/slug|url[- ]?friendly/.test(lower)) operation = "slugify";
  else if (/extract.*number|find.*number|numbers? from/.test(lower)) operation = "extract_numbers";
  else if (/calculat|arithmetic|math|expression/.test(lower)) operation = "calculate";
  else if (/greet|welcome|hello|template|message/.test(lower)) operation = "template";
  return normalize({ operation }, toolName, intent);
}

function parseModelTool(text: string, toolName: string, intent: string) {
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) throw new Error("The model did not return a tool definition.");
  return normalize(JSON.parse(match[0]), toolName, intent);
}

const contract = `You generate safe MCP tool definitions, never arbitrary code. Return only JSON with keys: name, description, argument, operation, template, sampleInput. operation MUST be one of: echo, uppercase, lowercase, reverse, word_count, slugify, extract_numbers, calculate, template. Pick the closest useful operation. For template, include {input} exactly once. Do not add network calls, storage, shell commands, secrets, or executable code.`;

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const toolName = safeName(body.toolName);
    const intent = String(body.intent || "").slice(0, 1200);
    if (!intent) return NextResponse.json({ error: "Describe what the tool should do." }, { status: 400 });

    if (!body.provider || body.provider === "demo") {
      return NextResponse.json({ tool: infer(toolName, intent) }, { headers: { "Cache-Control": "no-store" } });
    }
    if (!body.apiKey || !body.model) {
      return NextResponse.json({ error: "Model ID and API key are required for this provider." }, { status: 400 });
    }

    const userPrompt = `Tool name: ${toolName}\nWhat it should do: ${intent}`;
    let text = "";
    if (body.provider === "anthropic") {
      const response = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "x-api-key": body.apiKey, "anthropic-version": "2023-06-01", "Content-Type": "application/json" },
        body: JSON.stringify({ model: body.model, max_tokens: 350, system: contract, messages: [{ role: "user", content: userPrompt }] }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.message || `Anthropic returned ${response.status}`);
      text = (data.content || []).filter((part: { type: string }) => part.type === "text").map((part: { text: string }) => part.text).join("");
    } else {
      const endpoint = body.provider === "openrouter"
        ? "https://openrouter.ai/api/v1/chat/completions"
        : "https://api.openai.com/v1/chat/completions";
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { Authorization: `Bearer ${body.apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model: body.model, messages: [{ role: "system", content: contract }, { role: "user", content: userPrompt }], max_completion_tokens: 350 }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.message || `${body.provider} returned ${response.status}`);
      text = data.choices?.[0]?.message?.content || "";
    }

    return NextResponse.json({ tool: parseModelTool(text, toolName, intent) }, { headers: { "Cache-Control": "no-store" } });
  } catch (caught) {
    const message = caught instanceof Error ? caught.message : "Tool generation failed";
    return NextResponse.json({ error: message }, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}
