import { NextResponse } from "next/server";

const VERSION = "2026-07-28";

const tools = [
  {
    name: "weather_current",
    title: "Current weather",
    description: "Get current temperature, weather conditions, and wind for a supported city.",
    inputSchema: {
      type: "object",
      properties: {
        location: { type: "string", description: "City name" },
        units: { type: "string", enum: ["metric", "imperial"], default: "metric" },
      },
      required: ["location"],
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: "calculator_arithmetic",
    title: "Arithmetic calculator",
    description: "Evaluate a basic arithmetic expression.",
    inputSchema: {
      type: "object",
      properties: { expression: { type: "string" } },
      required: ["expression"],
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: "text_transform",
    title: "Text transform",
    description: "Convert text to uppercase, lowercase, reverse it, or create a URL slug.",
    inputSchema: {
      type: "object",
      properties: {
        text: { type: "string", description: "Text to transform" },
        action: { type: "string", enum: ["uppercase", "lowercase", "reverse", "slugify"], default: "uppercase" },
      },
      required: ["text", "action"],
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: "json_format",
    title: "JSON formatter",
    description: "Validate and neatly format a JSON string.",
    inputSchema: {
      type: "object",
      properties: { json: { type: "string", description: "JSON text" } },
      required: ["json"],
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: "uuid_generate",
    title: "UUID generator",
    description: "Generate a random UUID using the server runtime.",
    inputSchema: { type: "object", properties: {}, required: [] },
    annotations: { readOnlyHint: true },
  },
  {
    name: "github_repo_summary",
    title: "GitHub repository summary",
    description: "Read public metadata for an owner/repository pair.",
    inputSchema: {
      type: "object",
      properties: { repository: { type: "string", description: "owner/repository" } },
      required: ["repository"],
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: "workspace_note_create",
    title: "Create workspace note",
    description: "Demonstrate a state-changing tool without persisting real data.",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string" },
        body: { type: "string" },
      },
      required: ["title"],
    },
    annotations: { readOnlyHint: false, destructiveHint: false },
  },
  {
    name: "datetime_now",
    title: "Current date and time",
    description: "Get the current server time formatted for a timezone.",
    inputSchema: {
      type: "object",
      properties: { timezone: { type: "string", description: "IANA timezone, for example Asia/Kolkata", default: "UTC" } },
      required: [],
    },
    annotations: { readOnlyHint: true },
  },
];

const presetTools: Record<string, string[]> = {
  utility: ["calculator_arithmetic", "text_transform", "json_format", "uuid_generate"],
  web: ["weather_current", "github_repo_summary"],
  productivity: ["datetime_now", "workspace_note_create"],
};

type WorkshopTool = {
  name: string;
  title: string;
  description: string;
  argument: string;
  arguments: string[];
  operation: string;
  template: string;
  inputSchema: {
    type: "object";
    properties: Record<string, { type: "string" | "number" | "boolean"; description: string; examples?: unknown[] }>;
    required: string[];
  };
  annotations: { readOnlyHint: boolean; destructiveHint: boolean };
};

function workshopToolFrom(request: Request): WorkshopTool | null {
  const params = new URL(request.url).searchParams;
  if (params.get("workshop") !== "1") return null;
  const rawName = params.get("tool") || "my_tool";
  const rawArgument = params.get("argument") || "input";
  const name = /^[a-zA-Z0-9_-]{1,64}$/.test(rawName) ? rawName : "my_tool";
  const argument = /^[a-zA-Z0-9_]{1,48}$/.test(rawArgument) ? rawArgument : "input";
  let argumentDefinitions: { name: string; type?: string; description?: string; placeholder?: string; required?: boolean }[] = [];
  try {
    const parsed = JSON.parse(params.get("arguments") || "[]");
    if (Array.isArray(parsed)) argumentDefinitions = parsed;
  } catch {
    argumentDefinitions = [];
  }
  const normalizedArguments = argumentDefinitions
    .map((item) => ({
      name: /^[a-zA-Z0-9_]{1,48}$/.test(String(item?.name || "")) ? String(item.name) : "",
      type: (["string", "number", "boolean"] as string[]).includes(String(item?.type))
        ? String(item.type) as "string" | "number" | "boolean"
        : "string",
      description: String(item?.description || "Tool input").slice(0, 120),
      placeholder: String(item?.placeholder || "").slice(0, 100),
      required: item?.required !== false,
    }))
    .filter((item, index, values) => item.name && values.findIndex((candidate) => candidate.name === item.name) === index)
    .slice(0, 4);
  if (!normalizedArguments.length) normalizedArguments.push({ name: argument, type: "string", description: `Value passed to ${name}`, placeholder: "Enter a value", required: true });
  const description = (params.get("description") || "Handle a workshop input").slice(0, 240);
  const mutation = params.get("mutation") === "true";
  const allowedOperations = new Set(["echo", "uppercase", "lowercase", "reverse", "word_count", "slugify", "extract_numbers", "calculate", "template", "rainfall_lookup", "route_estimate"]);
  const requestedOperation = params.get("operation") || "echo";
  const operation = allowedOperations.has(requestedOperation) ? requestedOperation : "echo";
  return {
    name,
    title: name.replaceAll("_", " "),
    description,
    argument: normalizedArguments[0].name,
    arguments: normalizedArguments.map((item) => item.name),
    operation,
    template: (params.get("template") || "{input}").slice(0, 220),
    inputSchema: {
      type: "object",
      properties: Object.fromEntries(normalizedArguments.map((item) => [item.name, {
        type: item.type,
        description: item.description,
        ...(item.placeholder ? { examples: [item.type === "number" ? Number(item.placeholder) || item.placeholder : item.type === "boolean" ? item.placeholder === "true" : item.placeholder] } : {}),
      }])),
      required: normalizedArguments.filter((item) => item.required).map((item) => item.name),
    },
    annotations: { readOnlyHint: !mutation, destructiveHint: false },
  };
}

const cities: Record<string, { lat: number; lon: number; label: string }> = {
  delhi: { lat: 28.6139, lon: 77.209, label: "Delhi" },
  bengaluru: { lat: 12.9716, lon: 77.5946, label: "Bengaluru" },
  bangalore: { lat: 12.9716, lon: 77.5946, label: "Bengaluru" },
  london: { lat: 51.5072, lon: -0.1276, label: "London" },
  "new york": { lat: 40.7128, lon: -74.006, label: "New York" },
};

async function resolvePoint(value: string) {
  const coordinateMatch = value.trim().match(/^(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)$/);
  if (coordinateMatch) {
    const lat = Number(coordinateMatch[1]);
    const lon = Number(coordinateMatch[2]);
    if (Math.abs(lat) <= 90 && Math.abs(lon) <= 180) return { lat, lon, label: `${lat}, ${lon}` };
  }
  const known = cities[value.toLowerCase().trim()];
  if (known) return known;
  const url = new URL("https://geocoding-api.open-meteo.com/v1/search");
  url.searchParams.set("name", value);
  url.searchParams.set("count", "1");
  url.searchParams.set("language", "en");
  const response = await fetch(url, { headers: { Accept: "application/json" } });
  const data = await response.json();
  const match = data.results?.[0];
  if (!response.ok || !match) throw new Error(`Could not find “${value}”. Use a place name or latitude,longitude.`);
  return { lat: match.latitude, lon: match.longitude, label: [match.name, match.country].filter(Boolean).join(", ") };
}

async function routeEstimate(originValue: string, destinationValue: string) {
  const [origin, destination] = await Promise.all([resolvePoint(originValue), resolvePoint(destinationValue)]);
  const routeUrl = new URL(`https://router.project-osrm.org/route/v1/driving/${origin.lon},${origin.lat};${destination.lon},${destination.lat}`);
  routeUrl.searchParams.set("overview", "false");
  routeUrl.searchParams.set("steps", "false");
  const response = await fetch(routeUrl, { headers: { Accept: "application/json", "User-Agent": "OpenMCP-UI/1.0" } });
  const data = await response.json();
  const route = data.routes?.[0];
  if (!response.ok || !route) throw new Error("The public routing service could not find a driving route.");
  const distanceKm = Math.round((route.distance / 1000) * 10) / 10;
  const durationMinutes = Math.round(route.duration / 60);
  return { origin, destination, distanceKm, durationMinutes };
}

async function rainfallLookup(locationValue: string) {
  const location = await resolvePoint(locationValue);
  const url = new URL("https://api.open-meteo.com/v1/forecast");
  url.searchParams.set("latitude", String(location.lat));
  url.searchParams.set("longitude", String(location.lon));
  url.searchParams.set("current", "precipitation,rain,showers");
  url.searchParams.set("daily", "precipitation_sum,rain_sum,showers_sum");
  url.searchParams.set("forecast_days", "1");
  url.searchParams.set("timezone", "auto");
  const response = await fetch(url, { cache: "no-store", headers: { Accept: "application/json" } });
  const data = await response.json();
  if (!response.ok || !data.current || !data.daily) throw new Error("The rainfall service could not return data for that place.");
  return {
    location,
    currentPrecipitationMm: Number(data.current.precipitation || 0),
    currentRainMm: Number(data.current.rain || 0),
    currentShowersMm: Number(data.current.showers || 0),
    todayPrecipitationMm: Number(data.daily.precipitation_sum?.[0] || 0),
    todayRainMm: Number(data.daily.rain_sum?.[0] || 0),
    todayShowersMm: Number(data.daily.showers_sum?.[0] || 0),
    observedAt: data.current.time,
    timezone: data.timezone,
  };
}

function result(id: string | number | null, value: unknown, status = 200) {
  return NextResponse.json(
    { jsonrpc: "2.0", id, result: value },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

function error(id: string | number | null, code: number, message: string, status = 400) {
  return NextResponse.json(
    { jsonrpc: "2.0", id, error: { code, message } },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

function calculate(expression: string) {
  if (!/^[\d\s()+\-*/.]+$/.test(expression) || expression.length > 80) {
    throw new Error("Only basic arithmetic expressions are accepted.");
  }
  const tokens = expression.match(/\d*\.?\d+|[()+\-*/]/g) || [];
  let cursor = 0;

  const parsePrimary = (): number => {
    const token = tokens[cursor++];
    if (token === "(") {
      const value = parseExpression();
      if (tokens[cursor++] !== ")") throw new Error("Unbalanced parentheses.");
      return value;
    }
    if (token === "+") return parsePrimary();
    if (token === "-") return -parsePrimary();
    const value = Number(token);
    if (!Number.isFinite(value)) throw new Error("Invalid number.");
    return value;
  };

  const parseTerm = (): number => {
    let value = parsePrimary();
    while (tokens[cursor] === "*" || tokens[cursor] === "/") {
      const operator = tokens[cursor++];
      const right = parsePrimary();
      if (operator === "/" && right === 0) throw new Error("Division by zero.");
      value = operator === "*" ? value * right : value / right;
    }
    return value;
  };

  const parseExpression = (): number => {
    let value = parseTerm();
    while (tokens[cursor] === "+" || tokens[cursor] === "-") {
      const operator = tokens[cursor++];
      const right = parseTerm();
      value = operator === "+" ? value + right : value - right;
    }
    return value;
  };

  const value = parseExpression();
  if (cursor !== tokens.length || !Number.isFinite(value)) {
    throw new Error("Invalid arithmetic expression.");
  }
  return value;
}

async function callTool(name: string, args: Record<string, unknown>, workshopTool?: WorkshopTool | null) {
  if (workshopTool && name === workshopTool.name) {
    if (workshopTool.operation === "rainfall_lookup") {
      const locationValue = String(args[workshopTool.argument] || "").trim();
      if (!locationValue) throw new Error(`Provide ${workshopTool.argument}.`);
      const rainfall = await rainfallLookup(locationValue);
      const output = `${rainfall.location.label}: current precipitation is ${rainfall.currentPrecipitationMm} mm, and today’s forecast total is ${rainfall.todayPrecipitationMm} mm.`;
      return {
        resultType: "complete",
        content: [{ type: "text", text: output }],
        structuredContent: { workshop: true, tool: workshopTool.name, operation: workshopTool.operation, ...rainfall },
      };
    }
    if (workshopTool.operation === "route_estimate") {
      const origin = String(args[workshopTool.arguments[0]] || "");
      const destination = String(args[workshopTool.arguments[1]] || "");
      if (!origin || !destination) throw new Error("Provide both origin and destination.");
      const route = await routeEstimate(origin, destination);
      const output = `${route.origin.label} to ${route.destination.label} is about ${route.distanceKm} km and ${route.durationMinutes} minutes by car. This is a current route estimate, not a traffic-adjusted ETA.`;
      return {
        resultType: "complete",
        content: [{ type: "text", text: output }],
        structuredContent: { workshop: true, tool: workshopTool.name, operation: workshopTool.operation, ...route, trafficAdjusted: false },
      };
    }
    const value = String(args[workshopTool.argument] || "");
    let output: string;
    if (workshopTool.operation === "uppercase") output = value.toUpperCase();
    else if (workshopTool.operation === "lowercase") output = value.toLowerCase();
    else if (workshopTool.operation === "reverse") output = Array.from(value).reverse().join("");
    else if (workshopTool.operation === "word_count") output = `${value.trim() ? value.trim().split(/\s+/).length : 0} words`;
    else if (workshopTool.operation === "slugify") output = value.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    else if (workshopTool.operation === "extract_numbers") output = (value.match(/-?\d*\.?\d+/g) || []).join(", ") || "No numbers found";
    else if (workshopTool.operation === "calculate") output = String(calculate(value));
    else if (workshopTool.operation === "template") {
      output = workshopTool.template.replaceAll("{input}", value);
      for (const argumentName of workshopTool.arguments) output = output.replaceAll(`{${argumentName}}`, String(args[argumentName] ?? ""));
    } else output = workshopTool.arguments.length > 1 ? JSON.stringify(args, null, 2) : value;
    return {
      resultType: "complete",
      content: [{ type: "text", text: output }],
      structuredContent: {
        workshop: true,
        tool: workshopTool.name,
        argument: workshopTool.argument,
        input: value,
        inputs: args,
        output,
        operation: workshopTool.operation,
      },
    };
  }
  if (name === "weather_current") {
    const requested = String(args.location || "Delhi").trim();
    let city = cities[requested.toLowerCase()];
    try {
      if (!city) {
        const geocodingUrl = new URL("https://geocoding-api.open-meteo.com/v1/search");
        geocodingUrl.searchParams.set("name", requested);
        geocodingUrl.searchParams.set("count", "1");
        geocodingUrl.searchParams.set("language", "en");
        const geocodingResponse = await fetch(geocodingUrl, { headers: { Accept: "application/json" } });
        const geocoding = await geocodingResponse.json();
        const match = geocoding.results?.[0];
        if (!geocodingResponse.ok || !match) throw new Error("city not found");
        city = { lat: match.latitude, lon: match.longitude, label: [match.name, match.country].filter(Boolean).join(", ") };
      }
      const imperial = String(args.units || "metric") === "imperial";
      const url = new URL("https://api.open-meteo.com/v1/forecast");
      url.searchParams.set("latitude", String(city.lat));
      url.searchParams.set("longitude", String(city.lon));
      url.searchParams.set("current", "temperature_2m,apparent_temperature,wind_speed_10m,weather_code");
      url.searchParams.set("timezone", "auto");
      if (imperial) {
        url.searchParams.set("temperature_unit", "fahrenheit");
        url.searchParams.set("wind_speed_unit", "mph");
      }
      const response = await fetch(url, { headers: { Accept: "application/json" } });
      if (!response.ok) throw new Error("weather upstream unavailable");
      const data = await response.json();
      const current = data.current;
      const temperatureUnit = imperial ? "°F" : "°C";
      const windUnit = imperial ? "mph" : "km/h";
      return {
        resultType: "complete",
        content: [
          {
            type: "text",
            text: `It is ${current.temperature_2m}${temperatureUnit} in ${city.label}, feels like ${current.apparent_temperature}${temperatureUnit}, with wind at ${current.wind_speed_10m} ${windUnit}.`,
          },
        ],
        structuredContent: { location: city.label, ...current },
      };
    } catch {
      return {
        resultType: "complete",
        content: [{ type: "text", text: `${requested} weather could not be refreshed, so no live value was returned.` }],
        isError: true,
      };
    }
  }
  if (name === "calculator_arithmetic") {
    const expression = String(args.expression || "0");
    const value = calculate(expression);
    return {
      resultType: "complete",
      content: [{ type: "text", text: `${expression} = ${value}` }],
      structuredContent: { expression, value },
    };
  }
  if (name === "text_transform") {
    const text = String(args.text || "");
    const action = String(args.action || "uppercase");
    const transformed = action === "lowercase"
      ? text.toLowerCase()
      : action === "reverse"
        ? Array.from(text).reverse().join("")
        : action === "slugify"
          ? text.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")
          : text.toUpperCase();
    return { resultType: "complete", content: [{ type: "text", text: transformed }], structuredContent: { action, input: text, output: transformed } };
  }
  if (name === "json_format") {
    const parsed = JSON.parse(String(args.json || "{}"));
    const formatted = JSON.stringify(parsed, null, 2);
    return { resultType: "complete", content: [{ type: "text", text: formatted }], structuredContent: parsed };
  }
  if (name === "uuid_generate") {
    const value = crypto.randomUUID();
    return { resultType: "complete", content: [{ type: "text", text: value }], structuredContent: { uuid: value } };
  }
  if (name === "github_repo_summary") {
    const repository = String(args.repository || "");
    if (!/^[\w.-]+\/[\w.-]+$/.test(repository)) throw new Error("Use owner/repository format.");
    const response = await fetch(`https://api.github.com/repos/${repository}`, {
      headers: { Accept: "application/vnd.github+json", "User-Agent": "mcp-glassbox" },
    });
    if (!response.ok) throw new Error(`GitHub returned ${response.status}.`);
    const data = await response.json();
    return {
      resultType: "complete",
      content: [{ type: "text", text: `${data.full_name} has ${data.stargazers_count} stars, ${data.forks_count} forks, and uses ${data.language || "multiple languages"}. ${data.description || "No description is set."}` }],
      structuredContent: { repository: data.full_name, stars: data.stargazers_count, forks: data.forks_count, language: data.language },
    };
  }
  if (name === "workspace_note_create") {
    const title = String(args.title || "Untitled note");
    return {
      resultType: "complete",
      content: [{ type: "text", text: `Demo note “${title}” was accepted. Nothing was persisted outside this request.` }],
      structuredContent: { id: `demo-${Date.now()}`, title, persisted: false },
    };
  }
  if (name === "datetime_now") {
    const timezone = String(args.timezone || "UTC");
    const now = new Date();
    let formatted: string;
    try {
      formatted = new Intl.DateTimeFormat("en", { dateStyle: "full", timeStyle: "long", timeZone: timezone }).format(now);
    } catch {
      throw new Error("Use a valid IANA timezone such as UTC or Asia/Kolkata.");
    }
    return { resultType: "complete", content: [{ type: "text", text: formatted }], structuredContent: { iso: now.toISOString(), timezone, formatted } };
  }
  throw new Error(`Unknown tool: ${name}`);
}

export async function POST(request: Request) {
  const workshopTool = workshopToolFrom(request);
  const requestUrl = new URL(request.url);
  const preset = requestUrl.searchParams.get("preset") || "";
  const activeTools = workshopTool
    ? [workshopTool]
    : presetTools[preset]
      ? tools.filter((tool) => presetTools[preset].includes(tool.name))
      : tools;
  let message: { id?: string | number; method?: string; params?: Record<string, unknown> };
  try {
    message = await request.json();
  } catch {
    return error(null, -32700, "Parse error");
  }
  const id = message.id ?? null;
  if (message.method === "initialize") {
    return result(id, {
      protocolVersion: "2025-06-18",
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: "mcp-glassbox-demo", version: "1.0.0" },
    });
  }
  if (message.method === "notifications/initialized") {
    return new Response(null, { status: 202 });
  }
  if (message.method === "server/discover") {
    return result(id, {
      resultType: "complete",
      supportedVersions: [VERSION, "2025-11-25", "2025-06-18"],
      capabilities: { tools: { listChanged: false } },
      ttlMs: 3_600_000,
      cacheScope: "public",
      _meta: { "io.modelcontextprotocol/serverInfo": { name: workshopTool ? "mcp-glassbox-workshop" : "mcp-glassbox-demo", version: "1.0.0" } },
    });
  }
  if (message.method === "tools/list") {
    return result(id, { resultType: "complete", tools: activeTools, ttlMs: 300_000, cacheScope: "public" });
  }
  if (message.method === "tools/call") {
    const params = message.params || {};
    try {
      const value = await callTool(String(params.name || ""), (params.arguments || {}) as Record<string, unknown>, workshopTool);
      return result(id, value);
    } catch (caught) {
      const messageText = caught instanceof Error ? caught.message : "Tool execution failed";
      return result(id, {
        resultType: "complete",
        content: [{ type: "text", text: messageText }],
        isError: true,
      });
    }
  }
  return error(id, -32601, "Method not found", 404);
}
