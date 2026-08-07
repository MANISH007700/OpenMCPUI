import { NextResponse } from "next/server";

type Tool = {
  name: string;
  title?: string;
  description?: string;
  inputSchema?: {
    properties?: Record<string, { type?: string; enum?: string[]; default?: unknown; description?: string; examples?: unknown[] }>;
    required?: string[];
  };
};

const toolSignals: Record<string, string[]> = {
  weather_current: ["weather", "temperature", "forecast", "wind", "hot", "cold"],
  calculator_arithmetic: ["calculate", "math", "arithmetic", "solve", "plus", "minus", "multiply", "divide"],
  text_transform: ["uppercase", "lowercase", "reverse", "slug", "transform", "capital"],
  json_format: ["json", "format", "validate", "pretty"],
  uuid_generate: ["uuid", "identifier", "unique id", "random id"],
  github_repo_summary: ["github", "repository", "repo", "stars", "forks"],
  workspace_note_create: ["note", "remember", "write down", "save"],
  datetime_now: ["time", "date", "today", "timezone", "clock"],
};

const reasons: Record<string, string> = {
  weather_current: "your request asks for current weather",
  calculator_arithmetic: "your request contains a calculation",
  text_transform: "your request asks to transform text",
  json_format: "your request contains JSON that needs formatting",
  uuid_generate: "your request asks for a new unique identifier",
  github_repo_summary: "your request mentions a GitHub repository",
  workspace_note_create: "your request asks to create a note",
  datetime_now: "your request asks for a date or time",
};

function words(value: string) {
  return value.toLowerCase().match(/[a-z0-9_]+/g) || [];
}

function title(tool: Tool) {
  return tool.title || tool.name.replaceAll("_", " ");
}

function chooseTool(prompt: string, tools: Tool[]) {
  if (tools.length === 1) return tools[0];
  const lower = prompt.toLowerCase();
  let winner = tools[0];
  let winningScore = -1;

  for (const tool of tools) {
    let score = 0;
    for (const signal of toolSignals[tool.name] || []) {
      if (lower.includes(signal)) score += signal.includes(" ") ? 5 : 3;
    }
    const searchable = new Set(words(`${tool.name} ${tool.title || ""} ${tool.description || ""}`));
    for (const token of words(prompt)) if (token.length > 3 && searchable.has(token)) score += 1;
    if (tool.name === "calculator_arithmetic" && /\d\s*[+\-*/×x]\s*\d/.test(prompt)) score += 8;
    if (tool.name === "github_repo_summary" && /[\w.-]+\/[\w.-]+/.test(prompt)) score += 5;
    if (tool.name === "json_format" && /[\[{][\s\S]*[\]}]/.test(prompt)) score += 5;
    if (score > winningScore) {
      winner = tool;
      winningScore = score;
    }
  }
  return winner;
}

function quoted(prompt: string) {
  return prompt.match(/[“"]([^”"]+)[”"]|[']([^']+)[']/)?.slice(1).find(Boolean) || "";
}

function afterCommand(prompt: string) {
  const cleaned = prompt
    .replace(/^(please\s+)?(can you\s+|could you\s+|i want you to\s+)?/i, "")
    .replace(/^(make|turn|convert|transform|reverse|uppercase|lowercase|slugify|format|calculate|compute|create|generate)\s+/i, "")
    .replace(/^(this|the following)\s+(text|json)\s*/i, "")
    .replace(/^[:\-]\s*/, "")
    .trim();
  return cleaned || prompt.trim();
}

function extractArguments(prompt: string, tool: Tool) {
  const lower = prompt.toLowerCase();
  const properties = tool.inputSchema?.properties || {};
  const required = new Set(tool.inputSchema?.required || []);
  const args: Record<string, unknown> = {};

  if (tool.name === "calculator_arithmetic") {
    const normalized = prompt.replaceAll("×", "*").replace(/\s+x\s+/gi, " * ");
    const start = normalized.search(/\(|-?\d/);
    const match = start >= 0 ? normalized.slice(start).match(/^[\d\s()+\-*/.]+/) : null;
    args.expression = (match?.[0] || prompt).trim();
  } else if (tool.name === "weather_current") {
    const known = ["New York", "Bengaluru", "Bangalore", "London", "Delhi"]
      .find((city) => lower.includes(city.toLowerCase()));
    const match = prompt.match(/(?:\bin\b|\bfor\b|\bat\b)\s+([a-zA-Z][a-zA-Z .'-]{1,50}?)(?:\s+(?:today|right now|now)|[?.!,]|$)/i);
    args.location = known || match?.[1]?.trim() || "Delhi";
    args.units = /fahrenheit|imperial|°f/.test(lower) ? "imperial" : "metric";
  } else if (tool.name === "github_repo_summary") {
    const urlMatch = prompt.match(/github\.com\/([\w.-]+)\/([\w.-]+)/i);
    const pairMatch = prompt.match(/\b([\w.-]+\/[\w.-]+)\b/);
    args.repository = urlMatch ? `${urlMatch[1]}/${urlMatch[2]}` : pairMatch?.[1]?.replace(/[.,!?]+$/, "") || "facebook/react";
  } else if (tool.name === "text_transform") {
    args.action = /lowercase|lower case/.test(lower)
      ? "lowercase"
      : /reverse|backward/.test(lower)
        ? "reverse"
        : /slug|url/.test(lower)
          ? "slugify"
          : "uppercase";
    args.text = quoted(prompt) || afterCommand(prompt)
      .replace(/^(?:this\s+)?(?:text\s+)?(?:to\s+)?(?:uppercase|lowercase|lower case|reverse|a url slug|slugify|slug)\s*/i, "")
      .replace(/^[:\-]\s*/, "");
  } else if (tool.name === "json_format") {
    args.json = prompt.match(/([\[{][\s\S]*[\]}])/)?.[1] || quoted(prompt) || "{}";
  } else if (tool.name === "datetime_now") {
    const zone = prompt.match(/\b(?:UTC|[A-Za-z_]+\/[A-Za-z_]+)\b/)?.[0];
    args.timezone = zone || (/india|kolkata/.test(lower) ? "Asia/Kolkata" : /london/.test(lower) ? "Europe/London" : /new york/.test(lower) ? "America/New_York" : "UTC");
  } else if (tool.name === "workspace_note_create") {
    const value = quoted(prompt) || afterCommand(prompt);
    args.title = value.slice(0, 70) || "New note";
    args.body = prompt;
  }

  for (const name of Object.keys(properties)) {
    if (args[name] !== undefined) continue;
    const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const namedValue = prompt.match(new RegExp(`\\b${escapedName}\\s*(?:=|:)\\s*(?:[“\"]([^”\"]+)[”\"]|'([^']+)'|([^,;\\n]+))`, "i"));
    const value = namedValue?.slice(1).find(Boolean)?.trim();
    if (value) args[name] = value;
  }

  const propertyNames = Object.keys(properties);
  if (!Object.keys(args).length && propertyNames.length >= 2) {
    const coordinatePairs = Array.from(prompt.matchAll(/-?\d{1,2}(?:\.\d+)?\s*,\s*-?\d{1,3}(?:\.\d+)?/g), (match) => match[0]);
    const fromTo = prompt.match(/\bfrom\s+(.+?)\s+to\s+(.+?)(?:[?.!]|$)/i);
    const between = prompt.match(/\bbetween\s+(.+?)\s+and\s+(.+?)(?:[?.!]|$)/i);
    const arrowParts = prompt.replace(/[“”"]/g, "").split(/\s*(?:→|->)\s*/);
    const values = coordinatePairs.length >= 2
      ? coordinatePairs
      : fromTo
        ? [fromTo[1], fromTo[2]]
        : between
          ? [between[1], between[2]]
          : arrowParts.length >= 2
            ? [arrowParts[0].replace(/^.*?with\s+/i, ""), arrowParts[1]]
            : [];
    if (values.length >= 2) {
      args[propertyNames[0]] = values[0].trim();
      args[propertyNames[1]] = values[1].trim();
    }
  }

  for (const [name, schema] of Object.entries(properties)) {
    if (args[name] === undefined && schema.default !== undefined) args[name] = schema.default;
    if (args[name] === undefined && required.has(name)) args[name] = quoted(prompt) || afterCommand(prompt);
    if (args[name] === undefined) continue;
    if (schema.enum?.length && !schema.enum.includes(String(args[name]))) args[name] = schema.default ?? schema.enum[0];
    if (schema.type === "number") {
      const number = Number(args[name]);
      if (Number.isFinite(number)) args[name] = number;
    }
    if (schema.type === "boolean") args[name] = String(args[name]).toLowerCase() === "true";
  }
  return args;
}

function argumentSentence(args: Record<string, unknown>) {
  const entries = Object.entries(args);
  if (!entries.length) return "It saw that this tool needs no arguments.";
  return `It prepared ${entries.map(([key, value]) => `${key} = “${String(value)}”`).join(" and ")}.`;
}

export async function POST(request: Request) {
  try {
    const body = await request.json() as { prompt?: unknown; serverName?: unknown; tools?: unknown };
    const prompt = String(body.prompt || "").trim().slice(0, 1400);
    const serverName = String(body.serverName || "the server").slice(0, 80);
    const tools = (Array.isArray(body.tools) ? body.tools : [])
      .filter((tool: unknown): tool is Tool => {
        const candidate = tool as Partial<Tool> | null;
        return Boolean(candidate && typeof candidate.name === "string" && /^[a-zA-Z0-9_-]{1,64}$/.test(candidate.name));
      })
      .slice(0, 24);
    if (!prompt) return NextResponse.json({ error: "Tell the client what you want done." }, { status: 400 });
    if (!tools.length) return NextResponse.json({ error: "Connect to a server with tools first." }, { status: 400 });

    const tool = chooseTool(prompt, tools);
    const args = extractArguments(prompt, tool);
    const reason = reasons[tool.name] || (tools.length === 1 ? "it is the tool this server provides" : "its description best matches your request");
    return NextResponse.json({
      toolName: tool.name,
      toolTitle: title(tool),
      arguments: args,
      reason,
      story: [
        `The client read your request: “${prompt}”`,
        `It checked all ${tools.length} tools shared by ${serverName}.`,
        `It chose ${title(tool)} because ${reason}.`,
        argumentSentence(args),
      ],
    }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "The client could not understand that request." }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }
}
