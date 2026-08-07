import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import test from "node:test";

async function callApp(pathname = "/", init = {}) {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);

  return worker.fetch(
    new Request(`http://localhost${pathname}`, {
      ...init,
      headers: { accept: "text/html", ...init.headers },
    }),
    {
      ASSETS: {
        fetch: async () => new Response("Not found", { status: 404 }),
      },
    },
    {
      waitUntil() {},
      passThroughOnException() {},
    },
  );
}

async function render(pathname = "/") {
  return callApp(pathname);
}

test("server-renders the minimal OpenMCP UI experience", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);

  const html = await response.text();
  assert.match(html, /<title>OpenMCP UI — Ask naturally, watch MCP handle the handoff<\/title>/i);
  assert.match(html, /Say what you need\./);
  assert.match(html, /MCP handles the handoff\./);
  assert.match(html, /Utility server/);
  assert.match(html, /Web data server/);
  assert.match(html, /Productivity server/);
  assert.match(html, /Connect client/);
  assert.match(html, /Ask naturally/);
  assert.match(html, /Create your own server/);
  assert.match(html, /Generated servers stay in this browser/);
  assert.doesNotMatch(html, /codex-preview|react-loading-skeleton/i);
  assert.doesNotMatch(html, /mcp\.figma\.com\/mcp\/html-to-design\/capture\.js/i);
});

test("ships the live MCP routes, social card, and Netlify configuration", async () => {
  const [mcpRoute, generatorRoute, routerRoute, providerModelsRoute, componentSource, netlifyConfig] = await Promise.all([
    readFile(new URL("../app/api/mcp/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/generate-tool/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/route-intent/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/provider-models/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/mcp-glassbox.tsx", import.meta.url), "utf8"),
    readFile(new URL("../netlify.toml", import.meta.url), "utf8"),
  ]);

  assert.match(mcpRoute, /server\/discover/);
  assert.match(mcpRoute, /tools\/list/);
  assert.match(mcpRoute, /tools\/call/);
  assert.match(mcpRoute, /2026-07-28/);
  assert.match(mcpRoute, /presetTools/);
  assert.match(mcpRoute, /word_count/);
  assert.match(mcpRoute, /route_estimate/);
  assert.match(mcpRoute, /router\.project-osrm\.org/);
  assert.match(mcpRoute, /rainfallLookup/);
  assert.match(mcpRoute, /precipitation_sum/);
  assert.match(generatorRoute, /api\.openai\.com/);
  assert.match(generatorRoute, /api\.anthropic\.com/);
  assert.match(generatorRoute, /openrouter\.ai/);
  assert.match(generatorRoute, /generativelanguage\.googleapis\.com/);
  assert.match(generatorRoute, /streamGenerateContent/);
  assert.match(generatorRoute, /slugify/);
  assert.match(generatorRoute, /text\/event-stream/);
  assert.match(generatorRoute, /streamOpenAiCompatible/);
  assert.match(generatorRoute, /rejected the API key/);
  assert.match(generatorRoute, /sampleText/);
  assert.match(generatorRoute, /value !== "\[object Object\]"/);
  assert.match(generatorRoute, /rainfall_lookup/);
  assert.match(generatorRoute, /modelOperation === "route_estimate" && requested\.length === 1/);
  assert.match(routerRoute, /chooseTool/);
  assert.match(routerRoute, /extractArguments/);
  assert.match(routerRoute, /The client read your request/);
  assert.match(providerModelsRoute, /api\.openai\.com\/v1\/models/);
  assert.match(providerModelsRoute, /api\.anthropic\.com\/v1\/models/);
  assert.match(providerModelsRoute, /openrouter\.ai\/api\/v1\/models\/user/);
  assert.match(providerModelsRoute, /generativelanguage\.googleapis\.com\/v1beta\/models/);
  assert.match(providerModelsRoute, /Cache-Control/);
  assert.match(componentSource, /Let the client choose & run/);
  assert.match(componentSource, /Choose how to generate the logic/);
  assert.match(componentSource, /What happened, step by step/);
  assert.match(componentSource, /Generating live/);
  assert.match(componentSource, /LIVE MODEL OUTPUT/);
  assert.match(componentSource, /models loaded from your account/);
  assert.match(componentSource, /Gemini/);
  assert.match(componentSource, /Built with/);
  assert.match(componentSource, /Manish Sharma/);
  assert.match(componentSource, /github\.com\/MANISH007700/);
  assert.match(componentSource, /What information does it need/);
  assert.match(componentSource, /View generated MCP code/);
  assert.match(componentSource, /input" : "inputs"} this tool expects/);
  assert.match(componentSource, /openmcpui\.custom-servers\.v1/);
  assert.match(componentSource, /JSON\.stringify\(customServers\.slice\(-12\)\)/);
  assert.match(netlifyConfig, /command\s*=\s*"npm run build:netlify"/);
  assert.match(netlifyConfig, /publish\s*=\s*"\.next"/);
  await access(new URL("../public/og.png", import.meta.url));
});

test("generated custom inputs keep their types and readable examples", async () => {
  const response = await callApp("/api/generate-tool", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "text/event-stream" },
    body: JSON.stringify({
      toolName: "rainfall_lookup",
      intent: "Return supplied rainfall information",
      provider: "demo",
      inputs: [
        { name: "city", type: "string", placeholder: "Mumbai", required: true, description: "City" },
        { name: "rainfall_mm", type: "number", placeholder: "25", required: true, description: "Rainfall" },
      ],
    }),
  });
  assert.equal(response.status, 200);
  const stream = await response.text();
  const resultBlock = stream.split(/\r?\n\r?\n/).find((block) => block.startsWith("event: result"));
  assert.ok(resultBlock);
  const data = JSON.parse(resultBlock.split(/\r?\n/).find((line) => line.startsWith("data: ")).slice(6));
  assert.equal(data.tool.sampleInput, "city: Mumbai, rainfall_mm: 25");
  assert.doesNotMatch(data.tool.sampleInput, /\[object Object\]/);
  assert.deepEqual(data.tool.arguments.map(({ name, type, required }) => ({ name, type, required })), [
    { name: "city", type: "string", required: true },
    { name: "rainfall_mm", type: "number", required: true },
  ]);
});

test("a one-input rain server keeps exactly that input", async () => {
  const response = await callApp("/api/generate-tool", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "text/event-stream" },
    body: JSON.stringify({
      toolName: "rain_server",
      intent: "Show millimeters of rainfall in an area",
      provider: "demo",
      inputs: [
        { name: "area", type: "string", placeholder: "Bengaluru", required: true, description: "Area to check" },
      ],
    }),
  });
  const stream = await response.text();
  const resultBlock = stream.split(/\r?\n\r?\n/).find((block) => block.startsWith("event: result"));
  assert.ok(resultBlock);
  const data = JSON.parse(resultBlock.split(/\r?\n/).find((line) => line.startsWith("data: ")).slice(6));
  assert.equal(data.tool.operation, "rainfall_lookup");
  assert.deepEqual(data.tool.arguments.map(({ name }) => name), ["area"]);
  assert.equal(data.tool.sampleInput, "area: Bengaluru");
  assert.doesNotMatch(JSON.stringify(data.tool), /origin|destination/);
});
