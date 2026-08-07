"use client";

import { useMemo, useState } from "react";

type Provider = "demo" | "openai" | "anthropic" | "openrouter";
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
  custom?: boolean;
  logic?: string;
  toolCount?: number;
};
type GeneratedTool = {
  name: string;
  description: string;
  argument: string;
  operation: string;
  template: string;
  sampleInput: string;
  logicSummary: string;
};
type Packet = {
  direction: "up" | "down";
  label: string;
  payload: unknown;
};

const builtInServers: McpServer[] = [
  {
    id: "utility",
    name: "Utility server",
    description: "Everyday calculations and text operations.",
    endpoint: "/api/mcp?preset=utility",
    accent: "mint",
    glyph: "✦",
    toolCount: 4,
  },
  {
    id: "web",
    name: "Web data server",
    description: "Fresh information from public APIs.",
    endpoint: "/api/mcp?preset=web",
    accent: "blue",
    glyph: "◎",
    toolCount: 2,
  },
  {
    id: "productivity",
    name: "Productivity server",
    description: "Time and safe workspace actions.",
    endpoint: "/api/mcp?preset=productivity",
    accent: "amber",
    glyph: "□",
    toolCount: 2,
  },
];

const providerLabels: Record<Provider, string> = {
  demo: "Built-in generator",
  openai: "OpenAI",
  anthropic: "Anthropic",
  openrouter: "OpenRouter",
};

function json(value: unknown) {
  return JSON.stringify(value, null, 2);
}

function defaultInputs(tool: McpTool | null) {
  const result: Record<string, string> = {};
  for (const [name, schema] of Object.entries(tool?.inputSchema?.properties || {})) {
    result[name] = schema.default === undefined ? "" : String(schema.default);
  }
  return result;
}

function customEndpoint(serverName: string, tool: GeneratedTool) {
  const query = new URLSearchParams({
    workshop: "1",
    server: serverName,
    tool: tool.name,
    argument: tool.argument,
    description: tool.description,
    operation: tool.operation,
    template: tool.template,
    mutation: "false",
  });
  return `/api/mcp?${query.toString()}`;
}

export function McpGlassbox() {
  const [customServers, setCustomServers] = useState<McpServer[]>([]);
  const servers = useMemo(() => [...builtInServers, ...customServers], [customServers]);
  const [selectedServerId, setSelectedServerId] = useState("utility");
  const [connectedServerId, setConnectedServerId] = useState<string | null>(null);
  const [tools, setTools] = useState<McpTool[]>([]);
  const [selectedToolName, setSelectedToolName] = useState("");
  const [inputs, setInputs] = useState<Record<string, string>>({});
  const [result, setResult] = useState<unknown>(null);
  const [packets, setPackets] = useState<Packet[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [packetOpen, setPacketOpen] = useState(false);

  const [serverName, setServerName] = useState("My first server");
  const [serverDescription, setServerDescription] = useState("A small server created without writing code.");
  const [toolName, setToolName] = useState("text_helper");
  const [toolIntent, setToolIntent] = useState("Turn the input text into a clean URL slug");
  const [provider, setProvider] = useState<Provider>("demo");
  const [model, setModel] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [generated, setGenerated] = useState<GeneratedTool | null>(null);

  const selectedServer = servers.find((server) => server.id === selectedServerId) || servers[0];
  const connectedServer = servers.find((server) => server.id === connectedServerId) || null;
  const selectedTool = tools.find((tool) => tool.name === selectedToolName) || null;

  const selectServer = (id: string) => {
    setSelectedServerId(id);
    if (connectedServerId !== id) {
      setConnectedServerId(null);
      setTools([]);
      setSelectedToolName("");
      setInputs({});
    }
    setResult(null);
    setMessage("");
  };

  const callRpc = async (endpoint: string, method: string, params: Record<string, unknown>, id: number) => {
    const request = { jsonrpc: "2.0", id, method, params };
    setPackets((current) => [...current, { direction: "up", label: method, payload: request }]);
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        "MCP-Protocol-Version": "2026-07-28",
      },
      body: JSON.stringify(request),
    });
    const body = await response.json();
    setPackets((current) => [...current, { direction: "down", label: `${method} result`, payload: body }]);
    if (!response.ok || body.error) throw new Error(body.error?.message || "MCP request failed");
    return body.result;
  };

  const connectClient = async () => {
    if (!selectedServer || busy) return;
    setBusy(true);
    setMessage("Connecting client…");
    setPackets([]);
    setResult(null);
    try {
      await callRpc(selectedServer.endpoint, "server/discover", {}, 1);
      const listed = await callRpc(selectedServer.endpoint, "tools/list", {}, 2);
      const nextTools: McpTool[] = listed.tools || [];
      setTools(nextTools);
      setConnectedServerId(selectedServer.id);
      const first = nextTools[0] || null;
      setSelectedToolName(first?.name || "");
      setInputs(defaultInputs(first));
      setMessage(`${nextTools.length} tools ready`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not connect");
    } finally {
      setBusy(false);
    }
  };

  const chooseTool = (tool: McpTool) => {
    setSelectedToolName(tool.name);
    setInputs(defaultInputs(tool));
    setResult(null);
  };

  const callTool = async () => {
    if (!connectedServer || !selectedTool || busy) return;
    setBusy(true);
    setMessage(`Calling ${selectedTool.name}…`);
    try {
      const args: Record<string, unknown> = {};
      for (const [name, schema] of Object.entries(selectedTool.inputSchema?.properties || {})) {
        const value = inputs[name] ?? "";
        args[name] = schema.type === "number" ? Number(value) : schema.type === "boolean" ? value === "true" : value;
      }
      const response = await callRpc(
        connectedServer.endpoint,
        "tools/call",
        { name: selectedTool.name, arguments: args },
        packets.length + 1,
      );
      setResult(response);
      setMessage("Tool returned a response");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Tool call failed");
    } finally {
      setBusy(false);
    }
  };

  const generateServer = async () => {
    if (!serverName.trim() || !toolName.trim() || !toolIntent.trim() || busy) return;
    setBusy(true);
    setGenerated(null);
    setMessage("Generating runnable logic…");
    try {
      const response = await fetch("/api/generate-tool", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          serverName,
          serverDescription,
          toolName,
          intent: toolIntent,
          provider,
          model,
          apiKey,
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not generate the tool");
      setGenerated(body.tool);
      setMessage("Runnable tool generated");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not generate the tool");
    } finally {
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
      custom: true,
      logic: generated.logicSummary,
      toolCount: 1,
    };
    setCustomServers((current) => [...current, server]);
    setSelectedServerId(id);
    setConnectedServerId(null);
    setTools([]);
    setSelectedToolName("");
    setCreateOpen(false);
    setGenerated(null);
    setMessage("Server added. Connect the client to use it.");
  };

  const removeServer = (id: string) => {
    setCustomServers((current) => current.filter((server) => server.id !== id));
    if (selectedServerId === id) setSelectedServerId("utility");
    if (connectedServerId === id) {
      setConnectedServerId(null);
      setTools([]);
      setSelectedToolName("");
    }
  };

  return (
    <main className="minimal-shell">
      <header className="minimal-header">
        <button className="wordmark" onClick={() => selectServer("utility")} aria-label="OpenMCP UI home">
          <span><i /><i /><i /></span><b>OpenMCP UI</b>
        </button>
        <p>servers → client → response</p>
        <button className="create-button" onClick={() => setCreateOpen(true)}>＋ Create server</button>
      </header>

      <section className="minimal-hero">
        <span>MODEL CONTEXT PROTOCOL · MADE SIMPLE</span>
        <h1>Pick a server. Call a tool.</h1>
        <p>The server owns the tools. The client connects to one server and calls them for you.</p>
        <div className="three-steps">
          <div className={selectedServer ? "active" : ""}><b>1</b><span><strong>Choose a server</strong><small>See what it can do</small></span></div>
          <i>→</i>
          <div className={connectedServer ? "active" : ""}><b>2</b><span><strong>Connect the client</strong><small>Discover its tools</small></span></div>
          <i>→</i>
          <div className={result ? "active" : ""}><b>3</b><span><strong>Call a tool</strong><small>Get the response</small></span></div>
        </div>
      </section>

      <section className="minimal-workspace">
        <aside className="server-list">
          <div className="section-title"><span>01</span><div><h2>Servers</h2><p>{servers.length} available</p></div></div>
          <div className="server-items">
            {servers.map((server) => (
              <button key={server.id} className={`server-item ${selectedServerId === server.id ? "selected" : ""}`} onClick={() => selectServer(server.id)}>
                <span className={`server-glyph ${server.accent}`}>{server.glyph}</span>
                <div><strong>{server.name}</strong><small>{server.toolCount || 0} tools · {server.custom ? "created by you" : "ready"}</small></div>
                {connectedServerId === server.id ? <b className="connected-dot" title="Client connected" /> : <b>›</b>}
              </button>
            ))}
          </div>
          <button className="new-server-card" onClick={() => setCreateOpen(true)}><span>＋</span><div><strong>Create with AI</strong><small>Describe it. No code.</small></div></button>
        </aside>

        <section className="server-detail">
          <div className="section-title"><span>02</span><div><h2>{selectedServer.name}</h2><p>{selectedServer.description}</p></div></div>
          <div className="server-meta">
            <div><small>STATUS</small><strong><i /> Online</strong></div>
            <div><small>TRANSPORT</small><strong>Streamable HTTP</strong></div>
            <div><small>TOOLS</small><strong>{selectedServer.toolCount}</strong></div>
          </div>
          {selectedServer.logic && <div className="logic-note"><span>AI LOGIC</span><p>{selectedServer.logic}</p></div>}

          {connectedServerId === selectedServer.id ? (
            <div className="tool-list">
              <div className="tool-list-title"><span>Discovered tools</span><small>Click one to use it</small></div>
              {tools.map((tool) => (
                <button key={tool.name} className={selectedToolName === tool.name ? "selected" : ""} onClick={() => chooseTool(tool)}>
                  <span>{tool.annotations?.readOnlyHint === false ? "!" : "↗"}</span>
                  <div><strong>{tool.title || tool.name.replaceAll("_", " ")}</strong><small>{tool.description}</small></div>
                  <code>{tool.name}</code>
                </button>
              ))}
            </div>
          ) : (
            <div className="connect-empty">
              <div className={`big-server-icon ${selectedServer.accent}`}>{selectedServer.glyph}</div>
              <h3>Connect the client to see its tools</h3>
              <p>The client will ask this server what it offers. No setup or code is required.</p>
              <button onClick={connectClient} disabled={busy}>{busy ? "Connecting…" : "Connect client →"}</button>
            </div>
          )}
          {selectedServer.custom && <button className="remove-server" onClick={() => removeServer(selectedServer.id)}>remove this server</button>}
        </section>

        <aside className="client-panel-minimal">
          <div className="section-title"><span>03</span><div><h2>Client</h2><p>{connectedServer ? "connected" : "waiting for a server"}</p></div></div>
          <div className={`client-card ${connectedServer ? "connected" : ""}`}>
            <div className="client-orb">◇</div>
            <div><small>MCP CLIENT</small><strong>{connectedServer ? `Connected to ${connectedServer.name}` : "Not connected"}</strong></div>
            <span>{connectedServer ? "LIVE" : "IDLE"}</span>
          </div>

          {connectedServer && selectedTool ? (
            <div className="call-box">
              <div className="call-heading"><span>CALL TOOL</span><code>{selectedTool.name}</code></div>
              {Object.entries(selectedTool.inputSchema?.properties || {}).map(([name, schema]) => (
                <label key={name}>{name}{schema.enum ? (
                  <select value={inputs[name] || ""} onChange={(event) => setInputs((current) => ({ ...current, [name]: event.target.value }))}>
                    <option value="">choose…</option>
                    {schema.enum.map((option) => <option key={option} value={option}>{option}</option>)}
                  </select>
                ) : (
                  <textarea value={inputs[name] || ""} placeholder={schema.description || `Enter ${name}`} onChange={(event) => setInputs((current) => ({ ...current, [name]: event.target.value }))} />
                )}</label>
              ))}
              {!Object.keys(selectedTool.inputSchema?.properties || {}).length && <p className="no-input">This tool needs no input.</p>}
              <button className="call-button" onClick={callTool} disabled={busy}>{busy ? "Working…" : selectedTool.annotations?.readOnlyHint === false ? "Confirm & call →" : "Call tool →"}</button>
            </div>
          ) : (
            <div className="client-empty"><span>←</span><p>Choose a server and connect the client.</p></div>
          )}

          {result !== null && <div className="result-box"><div><span>RESPONSE</span><button onClick={() => setPacketOpen(true)}>view JSON</button></div><p>{(result as { content?: { type: string; text?: string }[] }).content?.find((item) => item.type === "text")?.text || "The tool returned structured data."}</p></div>}
          {message && <p className="status-message">{message}</p>}
        </aside>
      </section>

      <footer className="minimal-footer"><span><i /> OpenMCP UI</span><p>A tiny visual lab for servers, clients, and tools.</p><button onClick={() => setPacketOpen(true)}>{packets.length} protocol messages ↗</button></footer>

      {createOpen && (
        <div className="simple-modal-backdrop" onClick={() => setCreateOpen(false)}>
          <section className="create-modal" onClick={(event) => event.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="create-title">
            <button className="modal-close" onClick={() => setCreateOpen(false)}>×</button>
            <span className="modal-eyebrow">CREATE SERVER WITH AI</span>
            <h2 id="create-title">Describe the tool. We’ll build the logic.</h2>
            <p>No code editor. The generator creates a safe runnable tool and hosts it inside this playground.</p>
            <div className="create-fields">
              <label>Server name<input value={serverName} onChange={(event) => setServerName(event.target.value)} /></label>
              <label>Server description<input value={serverDescription} onChange={(event) => setServerDescription(event.target.value)} /></label>
              <label>Tool name<input value={toolName} onChange={(event) => setToolName(event.target.value.replace(/[^a-zA-Z0-9_-]/g, "_"))} /></label>
              <label>What should the tool do?<textarea value={toolIntent} onChange={(event) => setToolIntent(event.target.value)} placeholder="For example: count the words in the input text" /></label>
            </div>
            <details className="model-options">
              <summary>Use my own AI model <span>optional</span></summary>
              <div>
                <label>Provider<select value={provider} onChange={(event) => setProvider(event.target.value as Provider)}>{(Object.keys(providerLabels) as Provider[]).map((item) => <option key={item} value={item}>{providerLabels[item]}</option>)}</select></label>
                {provider !== "demo" && <><label>Model ID<input value={model} onChange={(event) => setModel(event.target.value)} placeholder="Exact model ID" /></label><label>API key<input type="password" value={apiKey} onChange={(event) => setApiKey(event.target.value)} placeholder="Used for this request only" /></label></>}
              </div>
            </details>
            {!generated ? <button className="generate-button" onClick={generateServer} disabled={busy}>{busy ? "Generating logic…" : "✦ Generate functioning tool"}</button> : (
              <div className="generated-card">
                <div><span>✓</span><p><strong>{generated.name} is runnable</strong><small>{generated.logicSummary}</small></p></div>
                <dl><div><dt>Input</dt><dd>{generated.argument}</dd></div><div><dt>Logic</dt><dd>{generated.operation}</dd></div><div><dt>Try</dt><dd>{generated.sampleInput}</dd></div></dl>
                <button onClick={addGeneratedServer}>Add server →</button>
              </div>
            )}
          </section>
        </div>
      )}

      {packetOpen && (
        <div className="simple-modal-backdrop" onClick={() => setPacketOpen(false)}>
          <section className="packet-modal" onClick={(event) => event.stopPropagation()}>
            <button className="modal-close" onClick={() => setPacketOpen(false)}>×</button>
            <span className="modal-eyebrow">PROTOCOL MESSAGES</span><h2>What the client sent and received</h2>
            <div className="packet-rows">{packets.length ? packets.map((packet, index) => <details key={`${packet.label}-${index}`}><summary><span>{packet.direction === "up" ? "↑" : "↓"}</span><strong>{packet.label}</strong><small>{packet.direction === "up" ? "client → server" : "server → client"}</small></summary><pre>{json(packet.payload)}</pre></details>) : <p>No messages yet. Connect a client or call a tool.</p>}</div>
          </section>
        </div>
      )}
    </main>
  );
}
