# OpenMCP UI

<div align="center">

[![Netlify Status](https://api.netlify.com/api/v1/badges/ee80ba91-355f-4c9a-af77-e5dcfbdb7c4b/deploy-status)](https://app.netlify.com/projects/openmcpui/deploys)
![MCP](https://img.shields.io/badge/Model_Context_Protocol-2026--07--28-6C5CE7)
![Next.js](https://img.shields.io/badge/Next.js-16.3.1-000000?logo=nextdotjs)
![React](https://img.shields.io/badge/React-19.2.8-149ECA?logo=react)
![TypeScript](https://img.shields.io/badge/TypeScript-5.9.3-3178C6?logo=typescript)

**A visual MCP playground for connecting servers, routing natural-language requests, and watching every tool call happen.**

[Live demo](https://openmcpui.netlify.app) · [Report an issue](https://github.com/MANISH007700/OpenMCPUI/issues)

</div>

![OpenMCP UI — the user asks, the client chooses, and the server runs](./public/og.png)

## What OpenMCP UI does

OpenMCP UI makes the Model Context Protocol visible. Instead of manually choosing
a tool and preparing JSON arguments, you write a request in plain English. The
client discovers the selected server's tools, chooses the best match, prepares
the arguments, calls the tool, and explains the complete handoff.

- Connect to three ready-to-use MCP server presets.
- Route plain-English requests to the correct tool automatically.
- Inspect the selected tool, prepared arguments, execution trace, and result.
- Generate a custom single-tool MCP server without writing code.
- Preview generated MCP TypeScript server code.
- Use built-in generation or bring an OpenAI, Anthropic, OpenRouter, or Gemini key.
- Keep generated servers in local browser storage across refreshes.
- Run live weather, routing, rainfall, GitHub, time, calculation, text, JSON, and UUID examples.

## How it works

```mermaid
flowchart LR
    U["1. Ask in plain English"] --> C["2. MCP client"]
    S["Selected MCP server"] -->|"initialize + tools/list"| C
    C -->|"match intent + prepare arguments"| T["3. Chosen tool"]
    T -->|"tools/call"| S
    S --> R["4. Structured result"]
    R --> V["5. Visible trace + answer"]
```

1. **Pick a server.** Choose Utility, Web Data, Productivity, or a server you generated.
2. **Connect the client.** The client initializes the MCP session and requests the server's tool list.
3. **Ask naturally.** `/api/route-intent` compares your request with the available tool schemas.
4. **Run the tool.** The client sends a JSON-RPC `tools/call` request to `/api/mcp`.
5. **Watch the handoff.** The interface displays the routing reason, prepared arguments, server response, and final answer.

## Included MCP servers

### Utility server

Arithmetic calculation, text transformation, JSON formatting, and UUID generation.

### Web data server

Live weather through Open-Meteo and public repository metadata through the GitHub API.

### Productivity server

Timezone-aware date and time plus a safe, non-persistent workspace-note demonstration.

### Custom server workshop

Describe a server, name its inputs, choose their types, and generate safe runnable
logic. Built-in generation works without credentials. Optional provider-backed
generation supports OpenAI, Anthropic, OpenRouter, and Gemini.

## API routes

- `POST /api/mcp` — MCP JSON-RPC discovery, tool listing, and tool execution.
- `POST /api/route-intent` — selects a tool and extracts schema-aware arguments.
- `POST /api/generate-tool` — streams a safe generated tool definition using SSE.
- `POST /api/provider-models` — validates a provider key and loads its available models.

## Run locally

### Requirements

- Node.js `>=22.13.0`
- npm

### Setup

```bash
git clone https://github.com/MANISH007700/OpenMCPUI.git
cd OpenMCPUI
npm ci
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

No environment variables are required for the built-in experience. Provider API
keys are entered in the interface only when you choose provider-backed generation.

## Useful commands

```bash
npm run dev            # Start the vinext development server
npm run lint           # Run ESLint
npm test               # Build and run the automated tests
npm run build          # Build the Cloudflare/vinext target
npm run build:netlify  # Build the Netlify/Next.js target
```

## Deployment

The production application is deployed at
**[openmcpui.netlify.app](https://openmcpui.netlify.app)**.

Netlify reads `netlify.toml` and uses:

- **Build command:** `npm run build:netlify`
- **Publish directory:** `.next`
- **Node.js:** `22`
- **Next.js runtime:** Netlify Next.js Runtime

Manual production deployment:

```bash
npx netlify-cli link --name openmcpui
npx netlify-cli deploy --prod --build
```

## Security and data handling

- API keys stay in React state and are sent only for model lookup or the active generation request.
- API keys are not written to local storage or committed to the repository.
- Only generated custom-server definitions are persisted in browser local storage.
- Generated tools are restricted to an allowlist of safe operations; arbitrary code is not executed.
- Arithmetic uses a dedicated parser rather than JavaScript `eval`.
- Provider and live-data requests have explicit error handling and timeouts.

## Project structure

```text
app/
  api/
    generate-tool/   Streaming tool generation
    mcp/             MCP JSON-RPC server
    provider-models/ Provider model discovery
    route-intent/    Natural-language tool routing
  mcp-glassbox.tsx   Interactive client and server workshop
  globals.css        Complete visual system
tests/               Build and behavior tests
worker/              Cloudflare worker entry point
public/              Icons and social preview
netlify.toml         Netlify production configuration
```

## Built with

[Next.js](https://nextjs.org) · [React](https://react.dev) ·
[TypeScript](https://www.typescriptlang.org) · [vinext](https://github.com/cloudflare/vinext) ·
[Cloudflare](https://www.cloudflare.com) · [Netlify](https://www.netlify.com) ·
[Drizzle ORM](https://orm.drizzle.team)

---

Built by [Manish Sharma](https://github.com/MANISH007700).
