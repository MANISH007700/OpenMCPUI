import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import test from "node:test";

async function render(pathname = "/") {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);

  return worker.fetch(
    new Request(`http://localhost${pathname}`, {
      headers: { accept: "text/html" },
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

test("server-renders the MCP Glassbox experience", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);

  const html = await response.text();
  assert.match(html, /<title>MCP Glassbox — Model Context Protocol, made visible<\/title>/i);
  assert.match(html, /Build both sides\. Watch them/);
  assert.match(html, /<em>talk\.<\/em>/);
  assert.match(html, /MCP IN ONE PICTURE/);
  assert.match(html, /Asks and translates/);
  assert.match(html, /Offers and executes/);
  assert.match(html, /Run the glassbox/);
  assert.match(html, /build server/i);
  assert.match(html, /build client/i);
  assert.match(html, /JSON-RPC 2\.0/);
  assert.doesNotMatch(html, /codex-preview|react-loading-skeleton/i);
  assert.doesNotMatch(html, /mcp\.figma\.com\/mcp\/html-to-design\/capture\.js/i);
});

test("ships the live MCP routes, social card, and Netlify configuration", async () => {
  const [mcpRoute, plannerRoute, netlifyConfig] = await Promise.all([
    readFile(new URL("../app/api/mcp/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/plan/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../netlify.toml", import.meta.url), "utf8"),
  ]);

  assert.match(mcpRoute, /server\/discover/);
  assert.match(mcpRoute, /tools\/list/);
  assert.match(mcpRoute, /tools\/call/);
  assert.match(mcpRoute, /2026-07-28/);
  assert.match(plannerRoute, /api\.openai\.com/);
  assert.match(plannerRoute, /api\.anthropic\.com/);
  assert.match(plannerRoute, /openrouter\.ai/);
  assert.match(netlifyConfig, /command\s*=\s*"npm run build:netlify"/);
  assert.match(netlifyConfig, /publish\s*=\s*"\.next"/);
  await access(new URL("../public/og.png", import.meta.url));
});
