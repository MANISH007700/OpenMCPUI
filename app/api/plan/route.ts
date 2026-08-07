import { NextResponse } from "next/server";

const toolContract = `Choose exactly one tool for the user's request. Return only JSON with this shape: {"tool":"name","arguments":{},"why":"one sentence"}. Available tools: weather_current(location, units), calculator_arithmetic(expression), github_repo_summary(repository), workspace_note_create(title, body).`;

function parsePlan(text: string) {
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) throw new Error("The model did not return a tool plan.");
  const plan = JSON.parse(match[0]);
  const allowed = new Set(["weather_current", "calculator_arithmetic", "github_repo_summary", "workspace_note_create"]);
  if (!allowed.has(plan.tool) || typeof plan.arguments !== "object") {
    throw new Error("The model returned an invalid tool plan.");
  }
  return plan;
}

export async function POST(request: Request) {
  try {
    const { provider, apiKey, model, prompt } = await request.json();
    if (!apiKey || !model || !prompt) {
      return NextResponse.json({ error: "Provider, model, key, and prompt are required." }, { status: 400 });
    }
    let text = "";
    if (provider === "anthropic") {
      const response = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "x-api-key": apiKey, "anthropic-version": "2023-06-01", "Content-Type": "application/json" },
        body: JSON.stringify({ model, max_tokens: 300, system: toolContract, messages: [{ role: "user", content: String(prompt).slice(0, 1200) }] }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.message || `Anthropic returned ${response.status}`);
      text = (data.content || []).filter((part: { type: string }) => part.type === "text").map((part: { text: string }) => part.text).join("");
    } else {
      const endpoint = provider === "openrouter" ? "https://openrouter.ai/api/v1/chat/completions" : "https://api.openai.com/v1/chat/completions";
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model, messages: [{ role: "system", content: toolContract }, { role: "user", content: String(prompt).slice(0, 1200) }], max_completion_tokens: 300 }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.message || `${provider} returned ${response.status}`);
      text = data.choices?.[0]?.message?.content || "";
    }
    return NextResponse.json({ plan: parsePlan(text) }, { headers: { "Cache-Control": "no-store" } });
  } catch (caught) {
    const message = caught instanceof Error ? caught.message : "Provider request failed";
    return NextResponse.json({ error: message }, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}
