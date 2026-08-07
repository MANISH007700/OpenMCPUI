"use client";

import { useEffect, useMemo, useState } from "react";

type Provider = "demo" | "openai" | "anthropic" | "openrouter" | "gemini";
type ProviderModel = { id: string; name: string; detail?: string };
type PropertySchema = {
  type?: string;
  description?: string;
  enum?: string[];
  default?: string | number | boolean;
};
type McpTool = {
  name: string;
  title?: string;
  description?: string;
  inputSchema?: {
    type?: string;
    properties?: Record<string, PropertySchema>;
    required?: string[];
  };
  annotations?: { readOnlyHint?: boolean };
};
type McpServer = {
  id: string;
  name: string;
  description: string;
  endpoint: string;
  accent: string;
  glyph: string;
  example: string;
  custom?: boolean;
  logic?: string;
  toolCount?: number;
};
type GeneratedTool = {
  name: string;
  description: string;
  argument: string;
  arguments: { name: string; description: string }[];
  operation: string;
  template: string;
  sampleInput: string;
  logicSummary: string;
  capabilityNote?: string;
  generationNote?: string;
};
type RouteDecision = {
  toolName: string;
  toolTitle: string;
  arguments: Record<string, unknown>;
  reason: string;
  story: string[];
};

const builtInServers: McpServer[] = [
  {
    id: "utility",
    name: "Utility server",
    description: "Calculations, text changes, JSON formatting, and UUIDs.",
    endpoint: "/api/mcp?preset=utility",
    accent: "mint",
    glyph: "✦",
    example: "Calculate (48 + 12) * 3",
    toolCount: 4,
  },
  {
    id: "web",
    name: "Web data server",
    description: "Live weather and public GitHub repository information.",
    endpoint: "/api/mcp?preset=web",
    accent: "blue",
    glyph: "◎",
    example: "What is the weather in Mumbai right now?",
    toolCount: 2,
  },
  {
    id: "productivity",
    name: "Productivity server",
    description: "Current time and safe demo workspace actions.",
    endpoint: "/api/mcp?preset=productivity",
    accent: "amber",
    glyph: "□",
    example: "What time is it in Asia/Kolkata?",
    toolCount: 2,
  },
];

const providerOptions: { id: Provider; name: string; detail: string; badge?: string }[] = [
  { id: "demo", name: "Built-in", detail: "Instant · no API key", badge: "Recommended" },
  { id: "openai", name: "OpenAI", detail: "Use your model and key" },
  { id: "anthropic", name: "Anthropic", detail: "Use your Claude model" },
  { id: "openrouter", name: "OpenRouter", detail: "Choose from routed models" },
  { id: "gemini", name: "Gemini", detail: "Use your Google AI key" },
];

function customEndpoint(serverName: string, tool: GeneratedTool) {
  const query = new URLSearchParams({
    workshop: "1",
    server: serverName,
    tool: tool.name,
    argument: tool.argument,
    arguments: JSON.stringify(tool.arguments || [{ name: tool.argument, description: "Tool input" }]),
    description: tool.description,
    operation: tool.operation,
    template: tool.template,
    mutation: "false",
  });
  return `/api/mcp?${query.toString()}`;
}

function responseText(value: unknown) {
  return (value as { content?: { type: string; text?: string }[] })?.content?.find((item) => item.type === "text")?.text
    || "The server returned structured data.";
}

export function McpGlassbox() {
  const [customServers, setCustomServers] = useState<McpServer[]>([]);
  const servers = useMemo(() => [...builtInServers, ...customServers], [customServers]);
  const [selectedServerId, setSelectedServerId] = useState("utility");
  const [connectedServerId, setConnectedServerId] = useState<string | null>(null);
  const [tools, setTools] = useState<McpTool[]>([]);
  const [selectedToolName, setSelectedToolName] = useState("");
  const [prompt, setPrompt] = useState(builtInServers[0].example);
  const [result, setResult] = useState<unknown>(null);
  const [story, setStory] = useState<string[]>([]);
  const [routeDecision, setRouteDecision] = useState<RouteDecision | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [storyOpen, setStoryOpen] = useState(false);

  const [serverName, setServerName] = useState("My first server");
  const [serverDescription, setServerDescription] = useState("A small server created without writing code.");
  const [toolName, setToolName] = useState("text_helper");
  const [toolIntent, setToolIntent] = useState("Turn the input text into a clean URL slug");
  const [provider, setProvider] = useState<Provider>("demo");
  const [model, setModel] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [providerModels, setProviderModels] = useState<ProviderModel[]>([]);
  const [modelsLoading, setModelsLoading] = useState(false);
  const [modelsError, setModelsError] = useState("");
  const [generated, setGenerated] = useState<GeneratedTool | null>(null);
  const [generationSteps, setGenerationSteps] = useState<string[]>([]);
  const [generationPreview, setGenerationPreview] = useState("");
  const [generationError, setGenerationError] = useState("");

  const selectedServer = servers.find((server) => server.id === selectedServerId) || servers[0];
  const connectedServer = servers.find((server) => server.id === connectedServerId) || null;

  useEffect(() => {
    if (provider === "demo" || apiKey.trim().length < 8) return;

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setModelsLoading(true);
      setModelsError("");
      try {
        const response = await fetch("/api/provider-models", {
          method: "POST",
          signal: controller.signal,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ provider, apiKey: apiKey.trim() }),
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "Could not load models for this key.");
        const nextModels = (body.models || []) as ProviderModel[];
        setProviderModels(nextModels);
        setModel((current) => nextModels.some((item) => item.id === current) ? current : nextModels[0]?.id || "");
      } catch (caught) {
        if (caught instanceof Error && caught.name === "AbortError") return;
        setProviderModels([]);
        setModelsError(caught instanceof Error ? caught.message : "Could not load models for this key.");
      } finally {
        if (!controller.signal.aborted) setModelsLoading(false);
      }
    }, 500);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [apiKey, provider]);

  const selectServer = (id: string) => {
    const next = servers.find((server) => server.id === id) || servers[0];
    setSelectedServerId(id);
    setPrompt(next.example);
    if (connectedServerId !== id) {
      setConnectedServerId(null);
      setTools([]);
      setSelectedToolName("");
      setStory([]);
      setRouteDecision(null);
    }
    setResult(null);
    setMessage("");
  };

  const callRpc = async (endpoint: string, method: string, params: Record<string, unknown>, id: number) => {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        "MCP-Protocol-Version": "2026-07-28",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
    });
    const body = await response.json();
    if (!response.ok || body.error) throw new Error(body.error?.message || "MCP request failed");
    return body.result;
  };

  const connectClient = async () => {
    if (!selectedServer || busy) return;
    setBusy(true);
    setMessage("The client is meeting the server…");
    setResult(null);
    setRouteDecision(null);
    setStory([`The client opened a connection to ${selectedServer.name}.`]);
    try {
      await callRpc(selectedServer.endpoint, "server/discover", {}, 1);
      setStory((current) => [...current, "The server replied: “Yes, I support MCP tools.”"]);
      const listed = await callRpc(selectedServer.endpoint, "tools/list", {}, 2);
      const nextTools: McpTool[] = listed.tools || [];
      setTools(nextTools);
      setConnectedServerId(selectedServer.id);
      setStory((current) => [...current, `The server shared ${nextTools.length} tools. The client can now choose between them automatically.`]);
      setMessage("Connected. Ask for anything this server can do.");
    } catch (error) {
      const text = error instanceof Error ? error.message : "Could not connect";
      setStory((current) => [...current, `The connection stopped because ${text.toLowerCase()}`]);
      setMessage(text);
    } finally {
      setBusy(false);
    }
  };

  const runRequest = async () => {
    if (!connectedServer || !prompt.trim() || !tools.length || busy) return;
    setBusy(true);
    setResult(null);
    setSelectedToolName("");
    setRouteDecision(null);
    setMessage("The client is understanding your request…");
    setStory([`You asked: “${prompt.trim()}”`, "The client is comparing your request with every available tool."]);
    try {
      const routingResponse = await fetch("/api/route-intent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt, serverName: connectedServer.name, tools }),
      });
      const routingBody = await routingResponse.json();
      if (!routingResponse.ok) throw new Error(routingBody.error || "The client could not choose a tool");
      const decision = routingBody as RouteDecision;
      setRouteDecision(decision);
      setSelectedToolName(decision.toolName);
      setStory(decision.story);
      setMessage(`The client chose ${decision.toolTitle}. The server is running it…`);

      const response = await callRpc(
        connectedServer.endpoint,
        "tools/call",
        { name: decision.toolName, arguments: decision.arguments },
        Date.now(),
      );
      const answer = responseText(response);
      setResult(response);
      setStory([
        ...decision.story,
        `The client called ${decision.toolTitle} on the server.`,
        `The server ran the tool and sent back: “${answer}”`,
      ]);
      setMessage("Done. The client chose, the server ran, and you got the answer.");
    } catch (error) {
      const text = error instanceof Error ? error.message : "The request could not be completed";
      setStory((current) => [...current, `The flow stopped because ${text.toLowerCase()}.`]);
      setMessage(text);
    } finally {
      setBusy(false);
    }
  };

  const generateServer = async () => {
    if (!serverName.trim() || !toolName.trim() || !toolIntent.trim() || busy) return;
    setBusy(true);
    setGenerated(null);
    setGenerationSteps([]);
    setGenerationPreview("");
    setGenerationError("");
    setMessage("Starting the live generation stream…");
    try {
      const response = await fetch("/api/generate-tool", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
        body: JSON.stringify({ serverName, serverDescription, toolName, intent: toolIntent, provider, model, apiKey }),
      });
      if (!response.ok || !response.body) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.error || "Could not start the generation stream");
      }
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let completedTool: GeneratedTool | null = null;
      let streamedError = "";
      const handleBlock = (block: string) => {
        const event = block.split(/\r?\n/).find((line) => line.startsWith("event:"))?.slice(6).trim() || "message";
        const raw = block.split(/\r?\n/).filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trimStart()).join("\n");
        if (!raw) return;
        const data = JSON.parse(raw);
        if (event === "status" && data.message) {
          setGenerationSteps((current) => current[current.length - 1] === data.message ? current : [...current, data.message]);
          setMessage(data.message);
        } else if (event === "token" && data.text) {
          setGenerationPreview((current) => `${current}${data.text}`.slice(-2400));
        } else if (event === "result" && data.tool) {
          completedTool = data.tool;
          setGenerated(data.tool);
        } else if (event === "error") {
          streamedError = data.message || "Generation failed";
          setGenerationError(streamedError);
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
      if (streamedError) throw new Error(streamedError);
      if (!completedTool) throw new Error("The stream ended before a tool was created.");
      setMessage("Runnable tool generated");
    } catch (error) {
      const text = error instanceof Error ? error.message : "Could not generate the tool";
      setGenerationError(text);
      setMessage(text);
    } finally {
      if (provider !== "demo") {
        setApiKey("");
        setProviderModels([]);
        setModelsLoading(false);
        setModelsError("");
      }
      setBusy(false);
    }
  };

  const addGeneratedServer = () => {
    if (!generated) return;
    const id = `custom-${Date.now()}`;
    const server: McpServer = {
      id,
      name: serverName.trim(),
      description: serverDescription.trim(),
      endpoint: customEndpoint(serverName.trim(), generated),
      accent: "violet",
      glyph: "✧",
      example: `Use ${generated.name} with “${generated.sampleInput}”`,
      custom: true,
      logic: generated.logicSummary,
      toolCount: 1,
    };
    setCustomServers((current) => [...current, server]);
    setSelectedServerId(id);
    setConnectedServerId(null);
    setTools([]);
    setPrompt(server.example);
    setSelectedToolName("");
    setStory([]);
    setCreateOpen(false);
    setGenerated(null);
    setMessage("Server added. Connect the client, then ask in plain English.");
  };

  const removeServer = (id: string) => {
    setCustomServers((current) => current.filter((server) => server.id !== id));
    if (selectedServerId === id) {
      setSelectedServerId("utility");
      setPrompt(builtInServers[0].example);
    }
    if (connectedServerId === id) {
      setConnectedServerId(null);
      setTools([]);
      setSelectedToolName("");
      setStory([]);
    }
  };

  return (
    <main className="minimal-shell">
      <header className="minimal-header">
        <button className="wordmark" onClick={() => selectServer("utility")} aria-label="OpenMCP UI home">
          <span><i /><i /><i /></span><b>OpenMCP UI</b>
        </button>
        <p>you ask → client chooses → server runs</p>
        <button className="create-button" onClick={() => setCreateOpen(true)}>＋ Create server</button>
      </header>

      <section className="minimal-hero">
        <span>MODEL CONTEXT PROTOCOL · MADE HUMAN</span>
        <h1>Say what you need.<br /><em>MCP handles the handoff.</em></h1>
        <p>Write one request in plain English. The client finds the right tool, prepares the arguments, and asks the server to run it.</p>
        <div className="three-steps">
          <div className={selectedServer ? "active" : ""}><b>1</b><span><strong>Pick a server</strong><small>It owns the tools</small></span></div>
          <i>→</i>
          <div className={connectedServer ? "active" : ""}><b>2</b><span><strong>Ask naturally</strong><small>No tool selection</small></span></div>
          <i>→</i>
          <div className={result ? "active" : ""}><b>3</b><span><strong>Watch it happen</strong><small>Choice, arguments, result</small></span></div>
        </div>
      </section>

      <section className="minimal-workspace">
        <aside className="server-list">
          <div className="section-title"><span>01</span><div><h2>Choose a server</h2><p>{servers.length} ready to use</p></div></div>
          <div className="server-items">
            {servers.map((server) => (
              <button key={server.id} className={`server-item ${selectedServerId === server.id ? "selected" : ""}`} onClick={() => selectServer(server.id)}>
                <span className={`server-glyph ${server.accent}`}>{server.glyph}</span>
                <div><strong>{server.name}</strong><small>{server.toolCount || 0} tools · {server.custom ? "created by you" : "ready"}</small></div>
                {connectedServerId === server.id ? <b className="connected-dot" title="Client connected" /> : <b>›</b>}
              </button>
            ))}
          </div>
          <button className="new-server-card" onClick={() => setCreateOpen(true)}><span>＋</span><div><strong>Create your own server</strong><small>AI writes the safe tool logic</small></div></button>
        </aside>

        <section className="server-detail">
          <div className="section-title"><span>02</span><div><h2>{selectedServer.name}</h2><p>{selectedServer.description}</p></div></div>
          <div className="server-meta">
            <div><small>STATUS</small><strong><i /> Online</strong></div>
            <div><small>CONNECTION</small><strong>HTTP</strong></div>
            <div><small>TOOLS</small><strong>{selectedServer.toolCount}</strong></div>
          </div>
          <div className="mcp-truth"><span>THE SIMPLE TRUTH</span><p><strong>The client chooses.</strong> The server shares and runs the tools.</p></div>
          {selectedServer.logic && <div className="logic-note"><span>GENERATED LOGIC</span><p>{selectedServer.logic}</p></div>}

          {connectedServerId === selectedServer.id ? (
            <div className="tool-list">
              <div className="tool-list-title"><span>Tools the client can choose</span><small>You do not need to click one</small></div>
              {tools.map((tool) => (
                <div key={tool.name} className={`tool-row ${selectedToolName === tool.name ? "selected" : ""}`}>
                  <span>{selectedToolName === tool.name ? "✓" : tool.annotations?.readOnlyHint === false ? "!" : "↗"}</span>
                  <div><strong>{tool.title || tool.name.replaceAll("_", " ")}</strong><small>{tool.description}</small></div>
                  <code>{selectedToolName === tool.name ? "chosen automatically" : "available"}</code>
                </div>
              ))}
            </div>
          ) : (
            <div className="connect-empty">
              <div className={`big-server-icon ${selectedServer.accent}`}>{selectedServer.glyph}</div>
              <h3>First, connect the client</h3>
              <p>The server will share its tool menu. After that, the client chooses the right tool for every request.</p>
              <button onClick={connectClient} disabled={busy}>{busy ? "Connecting…" : "Connect client →"}</button>
            </div>
          )}
          {selectedServer.custom && <button className="remove-server" onClick={() => removeServer(selectedServer.id)}>Remove this server</button>}
        </section>

        <aside className="client-panel-minimal">
          <div className="section-title"><span>03</span><div><h2>Ask the client</h2><p>{connectedServer ? "it will choose for you" : "connect a server first"}</p></div></div>
          <div className={`client-card ${connectedServer ? "connected" : ""}`}>
            <div className="client-orb">◇</div>
            <div><small>MCP CLIENT</small><strong>{connectedServer ? `Connected to ${connectedServer.name}` : "Not connected"}</strong></div>
            <span>{connectedServer ? "READY" : "IDLE"}</span>
          </div>

          {connectedServer ? (
            <div className="intent-box">
              <label htmlFor="client-request">What do you want done?</label>
              <textarea id="client-request" value={prompt} onChange={(event) => setPrompt(event.target.value)} placeholder="Ask in plain English…" />
              <button className="example-prompt" onClick={() => setPrompt(connectedServer.example)}>Try: {connectedServer.example}</button>
              <button className="call-button" onClick={runRequest} disabled={busy || !prompt.trim()}>{busy ? "Choosing and running…" : "Let the client choose & run →"}</button>
            </div>
          ) : (
            <div className="client-empty"><span>←</span><p>Choose a server and connect it. Then just describe what you want.</p></div>
          )}

          {routeDecision && <div className="route-choice"><span>AUTO-SELECTED</span><strong>{routeDecision.toolTitle}</strong><p>Because {routeDecision.reason}.</p></div>}
          {result !== null && <div className="result-box"><div><span>ANSWER FROM THE SERVER</span></div><p>{responseText(result)}</p></div>}
          {story.length > 0 && <div className="story-preview"><div><strong>What just happened</strong><button onClick={() => setStoryOpen(true)}>See all {story.length} steps</button></div><p>{story[story.length - 1]}</p></div>}
          {message && <p className="status-message">{message}</p>}
        </aside>
      </section>

      <footer className="minimal-footer"><span><i /> OpenMCP UI</span><p className="creator-credit">Built with <b>♥</b> by <a href="https://github.com/MANISH007700" target="_blank" rel="noreferrer">Manish Sharma</a></p><button onClick={() => setStoryOpen(true)}>See the simple history ↗</button></footer>

      {createOpen && (
        <div className="simple-modal-backdrop" onClick={() => setCreateOpen(false)}>
          <section className="create-modal" onClick={(event) => event.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="create-title">
            <button className="modal-close" onClick={() => setCreateOpen(false)}>×</button>
            <span className="modal-eyebrow">CREATE A FUNCTIONING MCP SERVER</span>
            <h2 id="create-title">Describe it. Choose your AI. Run it.</h2>
            <p>You provide the idea. The generator creates safe working tool logic that this client can discover and call.</p>
            <div className="modal-steps"><span><b>1</b> Describe</span><span><b>2</b> Choose generator</span><span><b>3</b> Add server</span></div>
            <div className="create-fields">
              <label>Server name<input value={serverName} onChange={(event) => { setServerName(event.target.value); setGenerated(null); }} /></label>
              <label>What is this server for?<input value={serverDescription} onChange={(event) => { setServerDescription(event.target.value); setGenerated(null); }} /></label>
              <label>Tool name<input value={toolName} onChange={(event) => { setToolName(event.target.value.replace(/[^a-zA-Z0-9_-]/g, "_")); setGenerated(null); }} /></label>
              <label>What should the tool do?<textarea value={toolIntent} onChange={(event) => { setToolIntent(event.target.value); setGenerated(null); }} placeholder="For example: count the words in any text" /></label>
            </div>

            <fieldset className="model-picker">
              <legend>Choose how to generate the logic</legend>
              <p>Built-in works immediately. Or use your preferred AI provider.</p>
              <div>
                {providerOptions.map((option) => (
                  <button type="button" key={option.id} disabled={busy} className={provider === option.id ? "selected" : ""} onClick={() => { setProvider(option.id); setModel(""); setApiKey(""); setProviderModels([]); setModelsLoading(false); setModelsError(""); setGenerated(null); setGenerationSteps([]); setGenerationPreview(""); setGenerationError(""); }}>
                    <span>{option.badge || "AI provider"}</span><strong>{option.name}</strong><small>{option.detail}</small><i>{provider === option.id ? "✓" : ""}</i>
                  </button>
                ))}
              </div>
            </fieldset>

            {provider !== "demo" && <div className="provider-fields">
              <div className="provider-heading">
                <div><span>CONNECT PROVIDER</span><strong>{providerOptions.find((option) => option.id === provider)?.name}</strong><small>Paste your key and the available models appear automatically.</small></div>
                <b>Key is never saved</b>
              </div>
              <label className="provider-key-field">API key
                <input type="password" autoComplete="off" spellCheck={false} value={apiKey} onChange={(event) => { const nextKey = event.target.value; setApiKey(nextKey); setProviderModels([]); setModelsError(""); setModelsLoading(nextKey.trim().length >= 8); setGenerated(null); }} placeholder={`Paste your ${providerOptions.find((option) => option.id === provider)?.name} API key`} />
                <small>Used only for model lookup and this generation request.</small>
              </label>
              <div className="provider-model-field">
                <label htmlFor="provider-model">Model</label>
                {!apiKey.trim() && <div className="model-placeholder">Paste your API key first</div>}
                {apiKey.trim() && modelsLoading && <div className="model-loading"><i /> Checking your key and loading models…</div>}
                {apiKey.trim() && !modelsLoading && providerModels.length > 0 && <>
                  <select id="provider-model" value={model} onChange={(event) => setModel(event.target.value)}>
                    {providerModels.map((item) => <option key={item.id} value={item.id}>{item.name}{item.detail ? ` — ${item.detail}` : ""}</option>)}
                  </select>
                  <small className="models-ready">✓ {providerModels.length} models loaded from your account</small>
                </>}
                {apiKey.trim() && !modelsLoading && modelsError && <>
                  <p className="models-error">{modelsError}</p>
                  <label className="manual-model-label">Enter a model ID manually<input value={model} onChange={(event) => setModel(event.target.value)} placeholder={provider === "gemini" ? "gemini model ID" : "Exact model ID"} /></label>
                </>}
              </div>
            </div>}

            {(busy || generationSteps.length > 0 || generationError) && <div className={`generation-stream ${generationError ? "error" : ""}`}>
              <div><strong>{generationError ? "Generation stopped" : busy ? "Generating live" : "Generation complete"}</strong>{busy && <span><i /> STREAMING</span>}</div>
              <ol>{generationSteps.map((step, index) => <li key={`${step}-${index}`}><span>{index === generationSteps.length - 1 && busy ? "…" : "✓"}</span><p>{step}</p></li>)}</ol>
              {generationPreview && <div className="token-preview"><span>LIVE MODEL OUTPUT</span><pre>{generationPreview}</pre></div>}
              {generationError && <p className="generation-error">{generationError}</p>}
            </div>}

            {!generated ? <button className="generate-button" onClick={generateServer} disabled={busy || (provider !== "demo" && (!apiKey.trim() || !model.trim()))}>{busy ? "Streaming generation…" : generationError ? "Try generation again →" : provider !== "demo" && !apiKey.trim() ? "Paste a key to continue" : provider !== "demo" && !model.trim() ? "Choose a model to continue" : `✦ Generate with ${providerOptions.find((option) => option.id === provider)?.name}`}</button> : (
              <div className="generated-card">
                <div><span>✓</span><p><strong>{generated.name} is ready to run</strong><small>{generated.logicSummary}</small></p></div>
                <dl><div><dt>INPUTS</dt><dd>{(generated.arguments || [{ name: generated.argument }]).map((item) => item.name).join(", ")}</dd></div><div><dt>LOGIC</dt><dd>{generated.operation}</dd></div><div><dt>EXAMPLE</dt><dd>{generated.sampleInput}</dd></div></dl>
                {generated.generationNote && <p className="tool-note">{generated.generationNote}</p>}
                {generated.capabilityNote && <p className="capability-note"><strong>Data note</strong>{generated.capabilityNote}</p>}
                <button onClick={addGeneratedServer}>Add server to the playground →</button>
              </div>
            )}
          </section>
        </div>
      )}

      {storyOpen && (
        <div className="simple-modal-backdrop" onClick={() => setStoryOpen(false)}>
          <section className="story-modal" onClick={(event) => event.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="story-title">
            <button className="modal-close" onClick={() => setStoryOpen(false)}>×</button>
            <span className="modal-eyebrow">NO TECHNICAL JARGON</span><h2 id="story-title">What happened, step by step</h2>
            <p className="story-intro">This is the MCP conversation translated into normal language.</p>
            <ol className="story-rows">{story.length ? story.map((sentence, index) => <li key={`${sentence}-${index}`}><span>{index + 1}</span><p>{sentence}</p></li>) : <li><span>1</span><p>Connect a server and ask the client something. The story will appear here.</p></li>}</ol>
          </section>
        </div>
      )}
    </main>
  );
}
