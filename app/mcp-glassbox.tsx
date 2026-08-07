"use client";

import { useMemo, useRef, useState } from "react";

type View = "playground" | "server" | "client";
type Protocol = "modern" | "legacy";
type Provider = "demo" | "openai" | "anthropic" | "openrouter";
type EventKind = "request" | "response" | "host" | "server" | "approval" | "error";

type TraceEvent = {
  id: string;
  at: string;
  title: string;
  subtitle: string;
  kind: EventKind;
  payload: unknown;
  latency?: number;
};

type ToolPlan = {
  tool: string;
  arguments: Record<string, unknown>;
  why: string;
};

type ServerDraft = {
  language: string;
  tool: string;
  description: string;
  argument: string;
  mutation: boolean;
};

type ClientDraft = {
  language: string;
  url: string;
  approval: string;
};

type DiscoveredTool = {
  name: string;
  description?: string;
  annotations?: { readOnlyHint?: boolean };
};

const stages = [
  ["01", "discover", "Meet the server"],
  ["02", "register", "Load its tools"],
  ["03", "decide", "Model picks one"],
  ["04", "approve", "Human checks"],
  ["05", "call", "Send JSON-RPC"],
  ["06", "execute", "Run the handler"],
  ["07", "context", "Return context"],
  ["08", "answer", "Model responds"],
] as const;

const suggestions = [
  "What’s the weather in Delhi?",
  "Calculate (48 + 12) * 3",
  "Summarize the GitHub repo MANISH007700/OpenMemoryUI",
  "Create a note called ‘learn MCP transports’",
];

const clientMeta = {
  "io.modelcontextprotocol/protocolVersion": "2026-07-28",
  "io.modelcontextprotocol/clientInfo": {
    name: "mcp-glassbox",
    version: "1.0.0",
  },
  "io.modelcontextprotocol/clientCapabilities": {
    elicitation: {},
  },
};

function stamp() {
  return new Date().toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function inferPlan(prompt: string): ToolPlan {
  const lower = prompt.toLowerCase();
  if (lower.includes("weather")) {
    const location = lower.includes("london")
      ? "London"
      : lower.includes("bengaluru") || lower.includes("bangalore")
        ? "Bengaluru"
        : lower.includes("new york")
          ? "New York"
          : "Delhi";
    return {
      tool: "weather_current",
      arguments: { location, units: "metric" },
      why: "The user needs fresh environmental data, so the host selected the server’s read-only weather tool.",
    };
  }
  if (lower.includes("repo") || lower.includes("github")) {
    const match = prompt.match(/([\w.-]+)\/([\w.-]+)/);
    return {
      tool: "github_repo_summary",
      arguments: {
        repository: match ? `${match[1]}/${match[2]}` : "MANISH007700/OpenMemoryUI",
      },
      why: "The prompt names a GitHub repository and asks for repository metadata.",
    };
  }
  if (lower.includes("note") || lower.includes("create")) {
    return {
      tool: "workspace_note_create",
      arguments: { title: "learn MCP transports", body: prompt },
      why: "This is a state-changing request, so the write tool is selected and must be approved.",
    };
  }
  const expression = prompt.match(/[\d\s()+\-*/.]{3,}/)?.[0]?.trim() || "(48 + 12) * 3";
  return {
    tool: "calculator_arithmetic",
    arguments: { expression },
    why: "The prompt contains an arithmetic expression that can be evaluated deterministically.",
  };
}

function pretty(value: unknown) {
  return JSON.stringify(value, null, 2);
}

function workshopUrl(server: ServerDraft) {
  const query = new URLSearchParams({
    workshop: "1",
    tool: server.tool || "my_tool",
    argument: server.argument || "input",
    description: server.description || "Handle a workshop input",
    mutation: String(server.mutation),
  });
  return `/api/mcp?${query.toString()}`;
}

export function McpGlassbox() {
  const [view, setView] = useState<View>("playground");
  const [protocol, setProtocol] = useState<Protocol>("modern");
  const [provider, setProvider] = useState<Provider>("demo");
  const [providerOpen, setProviderOpen] = useState(false);
  const [providerKey, setProviderKey] = useState("");
  const [providerModel, setProviderModel] = useState("");
  const [prompt, setPrompt] = useState(suggestions[0]);
  const [running, setRunning] = useState(false);
  const [stage, setStage] = useState(-1);
  const [events, setEvents] = useState<TraceEvent[]>([]);
  const [selected, setSelected] = useState<TraceEvent | null>(null);
  const [approval, setApproval] = useState<ToolPlan | null>(null);
  const [answer, setAnswer] = useState("");
  const [toolPlan, setToolPlan] = useState<ToolPlan | null>(null);
  const [toolResult, setToolResult] = useState<unknown>(null);
  const [discoveredTools, setDiscoveredTools] = useState<DiscoveredTool[]>([]);
  const [contextOpen, setContextOpen] = useState(false);
  const [toast, setToast] = useState("");
  const approvalResolve = useRef<((approved: boolean) => void) | null>(null);

  const [serverLanguage, setServerLanguage] = useState("typescript");
  const [serverTool, setServerTool] = useState("customer_lookup");
  const [serverDescription, setServerDescription] = useState(
    "Look up a customer by email address",
  );
  const [serverArgument, setServerArgument] = useState("email");
  const [serverMutation, setServerMutation] = useState(false);
  const [clientLanguage, setClientLanguage] = useState("typescript");
  const [clientUrl, setClientUrl] = useState("https://your-server.example/mcp");
  const [clientApproval, setClientApproval] = useState("always");
  const [activeServer, setActiveServer] = useState<ServerDraft | null>(null);
  const [activeClient, setActiveClient] = useState<ClientDraft | null>(null);

  const addEvent = (
    event: Omit<TraceEvent, "id" | "at">,
  ): TraceEvent => {
    const complete = {
      ...event,
      id: `evt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      at: stamp(),
    };
    setEvents((current) => [...current, complete]);
    return complete;
  };

  const notify = (message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(""), 2200);
  };

  const rpc = async (
    method: string,
    params: Record<string, unknown>,
    id: number,
  ) => {
    const body = {
      jsonrpc: "2.0",
      id,
      method,
      params:
        protocol === "modern"
          ? { ...params, _meta: clientMeta }
          : params,
    };
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    };
    if (protocol === "modern") {
      headers["MCP-Protocol-Version"] = "2026-07-28";
      headers["MCP-Client-Capabilities"] = "elicitation";
    } else {
      headers["MCP-Protocol-Version"] = "2025-06-18";
    }
    const sentAt = performance.now();
    addEvent({
      title: method,
      subtitle: "client → server",
      kind: "request",
      payload: { headers, body },
    });
    const endpoint = activeClient?.url || "/api/mcp";
    const response = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
    const data = await response.json();
    const latency = Math.round(performance.now() - sentAt);
    addEvent({
      title: `${method} result`,
      subtitle: `server → client · HTTP ${response.status}`,
      kind: response.ok ? "response" : "error",
      payload: data,
      latency,
    });
    if (!response.ok || data.error) {
      throw new Error(data.error?.message || `MCP request failed (${response.status})`);
    }
    return data.result;
  };

  const requestApproval = (plan: ToolPlan) =>
    new Promise<boolean>((resolve) => {
      approvalResolve.current = resolve;
      setApproval(plan);
    });

  const finishApproval = (approved: boolean) => {
    if (!approval || !approvalResolve.current) return;
    addEvent({
      title: approved ? "Tool call approved" : "Tool call denied",
      subtitle: "human → host",
      kind: "approval",
      payload: {
        approved,
        tool: approval.tool,
        arguments: approval.arguments,
      },
    });
    setApproval(null);
    const resolve = approvalResolve.current;
    approvalResolve.current = null;
    resolve(approved);
  };

  const planWithProvider = async (): Promise<ToolPlan> => {
    if (activeServer && activeClient?.url.includes("workshop=1")) {
      return {
        tool: activeServer.tool,
        arguments: { [activeServer.argument]: prompt },
        why: `Your workshop client discovered ${activeServer.tool} from the server you built, so the host can route this prompt into its declared ${activeServer.argument} argument.`,
      };
    }
    if (provider === "demo") return inferPlan(prompt);
    if (!providerKey || !providerModel) {
      setProviderOpen(true);
      throw new Error("Add a model and session-only API key first.");
    }
    const response = await fetch("/api/plan", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        provider,
        apiKey: providerKey,
        model: providerModel,
        prompt,
      }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "The provider could not plan this call.");
    return data.plan;
  };

  const runTrace = async () => {
    if (running || !prompt.trim()) return;
    setRunning(true);
    setEvents([]);
    setAnswer("");
    setToolPlan(null);
    setToolResult(null);
    setDiscoveredTools([]);
    try {
      setStage(0);
      addEvent({
        title: "User message received",
        subtitle: "user → MCP host",
        kind: "host",
        payload: { prompt, provider, protocol },
      });
      await wait(280);

      if (protocol === "modern") {
        await rpc("server/discover", {}, 1);
      } else {
        await rpc(
          "initialize",
          {
            protocolVersion: "2025-06-18",
            capabilities: {},
            clientInfo: { name: "mcp-glassbox", version: "1.0.0" },
          },
          1,
        );
        addEvent({
          title: "notifications/initialized",
          subtitle: "client → server · no response expected",
          kind: "request",
          payload: { jsonrpc: "2.0", method: "notifications/initialized" },
        });
      }

      setStage(1);
      const listed = await rpc("tools/list", {}, 2);
      setDiscoveredTools(listed.tools || []);
      addEvent({
        title: `${listed.tools?.length || 0} tools registered`,
        subtitle: "client registry → model context",
        kind: "host",
        payload: listed.tools,
      });
      await wait(300);

      setStage(2);
      const plan = await planWithProvider();
      setToolPlan(plan);
      addEvent({
        title: `${plan.tool} selected`,
        subtitle: `${provider === "demo" ? "transparent demo planner" : provider} → host`,
        kind: "host",
        payload: plan,
      });
      await wait(300);

      setStage(3);
      const asksEveryTime = !activeClient || activeClient.approval === "always";
      const asksForWrite = activeClient?.approval === "writes" && Boolean(activeServer?.mutation);
      const approved = asksEveryTime || asksForWrite ? await requestApproval(plan) : true;
      if (approved && !asksEveryTime && !asksForWrite) {
        addEvent({
          title: "Client policy auto-approved",
          subtitle: "client policy → host",
          kind: "approval",
          payload: { policy: activeClient?.approval, tool: plan.tool },
        });
      }
      if (!approved) {
        setAnswer("The tool call was cancelled. No data left the MCP host.");
        setStage(7);
        return;
      }

      setStage(4);
      await wait(180);
      setStage(5);
      addEvent({
        title: "Handler validating input",
        subtitle: `MCP server · ${plan.tool}`,
        kind: "server",
        payload: {
          inputSchema: "validated",
          arguments: plan.arguments,
          authorization: "same-origin demo",
        },
      });
      const result = await rpc(
        "tools/call",
        { name: plan.tool, arguments: plan.arguments },
        3,
      );
      setToolResult(result);

      setStage(6);
      addEvent({
        title: "Tool result added to context",
        subtitle: "MCP client → host → model",
        kind: "host",
        payload: {
          role: "tool",
          name: plan.tool,
          content: result.content,
        },
      });
      await wait(320);

      const text = result.content?.find((item: { type: string }) => item.type === "text")?.text;
      setAnswer(
        text
          ? `${text} This answer came back through a real MCP-style request handled by the server route you just watched.`
          : "The MCP server completed the call and returned structured content to the host.",
      );
      setStage(7);
      addEvent({
        title: "Final answer composed",
        subtitle: "model → host → user",
        kind: "host",
        payload: { basedOn: plan.tool, toolResult: result },
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error";
      addEvent({
        title: "Trace stopped",
        subtitle: "host error",
        kind: "error",
        payload: { message },
      });
      setAnswer(message);
      notify(message);
    } finally {
      setRunning(false);
    }
  };

  const serverCode = useMemo(() => {
    const readOnly = !serverMutation;
    if (serverLanguage === "python") {
      return `from fastapi import FastAPI, Request\nfrom fastapi.responses import JSONResponse\n\napp = FastAPI()\nVERSION = "2026-07-28"\n\nTOOL = {\n    "name": "${serverTool}",\n    "description": "${serverDescription}",\n    "inputSchema": {\n        "type": "object",\n        "properties": {"${serverArgument}": {"type": "string"}},\n        "required": ["${serverArgument}"]\n    },\n    "annotations": {"readOnlyHint": ${readOnly ? "True" : "False"}}\n}\n\n@app.post("/mcp")\nasync def mcp(request: Request):\n    message = await request.json()\n    method = message.get("method")\n    request_id = message.get("id")\n\n    if method == "server/discover":\n        result = {\n            "resultType": "complete",\n            "supportedVersions": [VERSION],\n            "capabilities": {"tools": {}},\n            "ttlMs": 3600000,\n            "cacheScope": "public"\n        }\n    elif method == "tools/list":\n        result = {"resultType": "complete", "tools": [TOOL]}\n    elif method == "tools/call" and message["params"]["name"] == TOOL["name"]:\n        value = message["params"]["arguments"]["${serverArgument}"]\n        # Replace this with your application/API call.\n        result = {\n            "resultType": "complete",\n            "content": [{"type": "text", "text": f"Handled: {value}"}]\n        }\n    else:\n        return JSONResponse({\n            "jsonrpc": "2.0", "id": request_id,\n            "error": {"code": -32601, "message": "Method not found"}\n        }, status_code=404)\n\n    return {"jsonrpc": "2.0", "id": request_id, "result": result}`;
    }
    return `const VERSION = "2026-07-28";\n\nconst tool = {\n  name: "${serverTool}",\n  description: "${serverDescription}",\n  inputSchema: {\n    type: "object",\n    properties: { ${serverArgument}: { type: "string" } },\n    required: ["${serverArgument}"],\n  },\n  annotations: { readOnlyHint: ${readOnly} },\n};\n\nexport default async function handler(request: Request) {\n  const message = await request.json();\n  const { id, method, params = {} } = message;\n  let result;\n\n  if (method === "server/discover") {\n    result = {\n      resultType: "complete",\n      supportedVersions: [VERSION],\n      capabilities: { tools: {} },\n      ttlMs: 3_600_000,\n      cacheScope: "public",\n    };\n  } else if (method === "tools/list") {\n    result = { resultType: "complete", tools: [tool] };\n  } else if (method === "tools/call" && params.name === tool.name) {\n    const value = params.arguments?.${serverArgument};\n    // Replace this with your application/API call.\n    result = {\n      resultType: "complete",\n      content: [{ type: "text", text: \`Handled: \${value}\` }],\n    };\n  } else {\n    return Response.json(\n      { jsonrpc: "2.0", id, error: { code: -32601, message: "Method not found" } },\n      { status: 404 },\n    );\n  }\n\n  return Response.json({ jsonrpc: "2.0", id, result });\n}`;
  }, [serverLanguage, serverTool, serverDescription, serverArgument, serverMutation]);

  const clientCode = useMemo(() => {
    if (clientLanguage === "python") {
      return `import requests\n\nSERVER_URL = "${clientUrl}"\nVERSION = "2026-07-28"\n\ndef call(method, params=None, request_id=1):\n    params = params or {}\n    params["_meta"] = {\n        "io.modelcontextprotocol/protocolVersion": VERSION,\n        "io.modelcontextprotocol/clientCapabilities": {}\n    }\n    response = requests.post(\n        SERVER_URL,\n        json={"jsonrpc": "2.0", "id": request_id, "method": method, "params": params},\n        headers={"MCP-Protocol-Version": VERSION},\n        timeout=20\n    )\n    response.raise_for_status()\n    return response.json()["result"]\n\nserver = call("server/discover")\ntools = call("tools/list", request_id=2)\nprint(server["capabilities"], tools["tools"])\n\n# Approval policy: ${clientApproval}\nresult = call(\n    "tools/call",\n    {"name": "your_tool", "arguments": {}},\n    request_id=3\n)\nprint(result)`;
    }
    return `const serverUrl = "${clientUrl}";\nconst protocolVersion = "2026-07-28";\nlet requestId = 0;\n\nasync function call(method, params = {}) {\n  const response = await fetch(serverUrl, {\n    method: "POST",\n    headers: {\n      "Content-Type": "application/json",\n      Accept: "application/json, text/event-stream",\n      "MCP-Protocol-Version": protocolVersion,\n    },\n    body: JSON.stringify({\n      jsonrpc: "2.0",\n      id: ++requestId,\n      method,\n      params: {\n        ...params,\n        _meta: {\n          "io.modelcontextprotocol/protocolVersion": protocolVersion,\n          "io.modelcontextprotocol/clientCapabilities": {},\n        },\n      },\n    }),\n  });\n  if (!response.ok) throw new Error(\`MCP request failed: \${response.status}\`);\n  const message = await response.json();\n  if (message.error) throw new Error(message.error.message);\n  return message.result;\n}\n\nconst server = await call("server/discover");\nconst tools = await call("tools/list");\nconsole.log(server.capabilities, tools.tools);\n\n// Approval policy: ${clientApproval}\nconst result = await call("tools/call", {\n  name: "your_tool",\n  arguments: {},\n});\nconsole.log(result);`;
  }, [clientLanguage, clientUrl, clientApproval]);

  const copyCode = async (code: string) => {
    await navigator.clipboard.writeText(code);
    notify("Copied to clipboard");
  };

  const downloadCode = (code: string, filename: string) => {
    const blob = new Blob([code], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
    URL.revokeObjectURL(url);
    notify("Starter downloaded");
  };

  const saveServerToPlayground = () => {
    const server: ServerDraft = {
      language: serverLanguage,
      tool: serverTool || "my_tool",
      description: serverDescription || "Handle a workshop input",
      argument: serverArgument || "input",
      mutation: serverMutation,
    };
    const url = workshopUrl(server);
    setActiveServer(server);
    setActiveClient(null);
    setClientUrl(url);
    setView("client");
    notify("Server saved. Now connect its client.");
  };

  const saveClientToPlayground = () => {
    const client = {
      language: clientLanguage,
      url: clientUrl,
      approval: clientApproval,
    };
    setActiveClient(client);
    setView("playground");
    setEvents([]);
    setDiscoveredTools([]);
    if (activeServer) {
      setPrompt(`Send this sample request through ${activeServer.tool}`);
    }
    notify("Client connected. The playground is ready.");
  };

  const useDemoPair = () => {
    setActiveServer(null);
    setActiveClient(null);
    setDiscoveredTools([]);
    setEvents([]);
    setPrompt(suggestions[0]);
    notify("Switched to the built-in demo pair.");
  };

  const discoveredCount = discoveredTools.length;
  const requestCount = events.filter((event) => event.kind === "request").length;
  const responseCount = events.filter((event) => event.kind === "response").length;
  const registryTools: DiscoveredTool[] = discoveredTools.length
    ? discoveredTools
    : activeServer
      ? [{ name: activeServer.tool, description: activeServer.description, annotations: { readOnlyHint: !activeServer.mutation } }]
      : [
          { name: "weather_current", annotations: { readOnlyHint: true } },
          { name: "calculator_arithmetic", annotations: { readOnlyHint: true } },
          { name: "github_repo_summary", annotations: { readOnlyHint: true } },
          { name: "workspace_note_create", annotations: { readOnlyHint: false } },
        ];
  const activeEndpoint = activeClient?.url || "/api/mcp";

  return (
    <main className="app-shell">
      <header className="topbar">
        <button className="brand" onClick={() => setView("playground")} aria-label="MCP Glassbox home">
          <span className="brand-mark"><i /><i /><i /></span>
          <span>MCP Glassbox</span>
          <small>protocol, made visible</small>
        </button>
        <nav className="main-nav" aria-label="Main navigation">
          {(["playground", "server", "client"] as View[]).map((item) => (
            <button key={item} className={view === item ? "active" : ""} onClick={() => setView(item)}>
              {item === "playground" ? "playground" : `build ${item}`}
            </button>
          ))}
        </nav>
        <div className="top-actions">
          <div className="era-toggle" aria-label="Protocol era">
            <button className={protocol === "modern" ? "active" : ""} onClick={() => setProtocol("modern")}>2026</button>
            <button className={protocol === "legacy" ? "active" : ""} onClick={() => setProtocol("legacy")}>legacy</button>
          </div>
          <button className="provider-button" onClick={() => setProviderOpen(true)}>
            <span className={`provider-dot ${provider}`} /> {provider === "demo" ? "demo host" : provider}
          </button>
          <a className="github-link" href="https://github.com/MANISH007700/OpenMemoryUI" target="_blank" rel="noreferrer" aria-label="Open GitHub repository">↗</a>
        </div>
      </header>

      {view === "playground" && (
        <>
          <section className="hero">
            <div className="eyebrow"><span className="pulse" /> learn it · build it · run it</div>
            <h1>Build both sides. Watch them <em>talk.</em></h1>
            <p>MCP is the shared protocol—not the model and not the tool. It gives an AI host a standard way to discover what a server offers, call it through a client, and receive typed results.</p>

            <div className="mcp-primer">
              <header><span>MCP IN ONE PICTURE</span><strong>One host. One client per server. Clear boundaries.</strong></header>
              <div className="mcp-picture" aria-label="Visual explanation of an MCP host, client, and server">
                <div className="mcp-node host-node"><span>01</span><b>AI host</b><small>owns model, chat & permission</small></div>
                <div className="mcp-link"><i>intent</i><b>JSON-RPC</b><i>result</i></div>
                <div className="mcp-node client-node"><span>02</span><b>MCP client</b><small>connects, discovers & routes</small></div>
                <div className="mcp-link"><i>tools/call</i><b>HTTP / stdio</b><i>content</i></div>
                <div className="mcp-node server-node"><span>03</span><b>MCP server</b><small>exposes tools & does the work</small></div>
              </div>
              <div className="role-difference">
                <div><span>CLIENT</span><strong>Asks and translates</strong><p>Lives with the AI host. It learns the server’s capabilities, applies client policy, sends protocol messages, and returns responses to context.</p></div>
                <div><span>SERVER</span><strong>Offers and executes</strong><p>Lives beside the data or application. It publishes tool contracts, validates arguments, runs handlers, and returns typed content.</p></div>
              </div>
            </div>

            <div className="connection-rack">
              <div className="rack-title"><span>YOUR PLAYGROUND PAIR</span><small>{activeServer && activeClient ? "Built by you · connected" : "Built-in demo · ready instantly"}</small></div>
              <button className={`rack-slot server ${activeServer ? "custom" : ""}`} onClick={() => setView("server")}>
                <span>▣</span><div><small>MCP SERVER</small><strong>{activeServer?.tool || "Glassbox demo server"}</strong><code>{activeServer ? (activeServer.mutation ? "write-capable" : "read-only") : "4 safe demo tools"}</code></div><b>{activeServer ? "edit" : "build"} →</b>
              </button>
              <div className={`rack-wire ${activeServer && activeClient ? "connected" : ""}`}><i /><span>◆</span><i /><small>{activeServer && activeClient ? "CONNECTED" : "DEMO LINK"}</small></div>
              <button className={`rack-slot client ${activeClient ? "custom" : ""}`} onClick={() => setView("client")}>
                <span>◇</span><div><small>MCP CLIENT</small><strong>{activeClient ? `${activeClient.language} client` : "Glassbox demo client"}</strong><code>{activeClient ? `${activeClient.approval} approval` : "always asks"}</code></div><b>{activeClient ? "edit" : "build"} →</b>
              </button>
              {activeServer && activeClient && <button className="demo-reset" onClick={useDemoPair}>use built-in demo</button>}
            </div>

            <div className="playground-label"><span>LIVE PLAYGROUND</span><p>Type a request, approve the call, then inspect every packet.</p></div>
            <div className="prompt-shell">
              <textarea aria-label="Prompt" value={prompt} onChange={(event) => setPrompt(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); runTrace(); } }} />
              <div className="prompt-footer">
                <span><kbd>↵</kbd> run trace</span>
                <button onClick={runTrace} disabled={running}>{running ? "Tracing…" : events.length ? "Run again →" : "Run the glassbox →"}</button>
              </div>
            </div>
            <div className="suggestions">
              {activeServer && <button onClick={() => setPrompt(`Send this sample request through ${activeServer.tool}`)}>Test my {activeServer.tool} server</button>}
              {suggestions.map((item) => <button key={item} onClick={() => setPrompt(item)}>{item}</button>)}
            </div>
          </section>

          <section className="era-note">
            <div><span>{protocol === "modern" ? "CURRENT" : "COMPAT"}</span><strong>{protocol === "modern" ? "Stateless MCP · 2026-07-28" : "Handshake MCP · 2025-06-18"}</strong></div>
            <p>{protocol === "modern" ? "Every request declares its protocol version and client capabilities. Discovery replaces the old session handshake." : "The client initializes a connection, negotiates capabilities, then sends an initialized notification before using tools."}</p>
          </section>

          <section className="pipeline" aria-label="MCP request stages">
            {stages.map(([number, name, note], index) => (
              <div key={name} className={`stage ${stage === index ? "active" : ""} ${stage > index ? "done" : ""}`}>
                <span>{stage > index ? "✓" : number}</span><div><strong>{name}</strong><small>{note}</small></div>
              </div>
            ))}
          </section>

          <section className="glass-grid">
            <article className={`glass-panel host-panel ${stage === 2 || stage >= 6 ? "lit" : ""}`}>
              <PanelHeading icon="◎" title="MCP host" tag="orchestrator" count={provider === "demo" ? "local" : provider} />
              <p className="panel-description">Owns the conversation, model, permissions, and one client per server.</p>
              <div className="host-message"><span>USER</span>{prompt}</div>
              <div className="host-route">
                <div><small>MODEL ROUTE</small><strong>{provider === "demo" ? "transparent planner" : providerModel || "model not set"}</strong></div>
                <span>→</span>
                <div><small>SELECTED TOOL</small><strong>{toolPlan?.tool || "waiting for a decision"}</strong></div>
              </div>
              {answer && <div className="answer-card"><span>FINAL ANSWER</span><p>{answer}</p></div>}
            </article>

            <article className={`glass-panel client-panel ${stage >= 1 && stage < 6 ? "lit" : ""}`}>
              <PanelHeading icon="◇" title="MCP client" tag="registry + policy" count={`${discoveredCount} tools`} />
              <p className="panel-description">Translates host intent into validated protocol requests, enforces the approval policy, and routes responses back.</p>
              <div className="registry-list">
                {registryTools.map((tool) => (
                  <div key={tool.name} className={toolPlan?.tool === tool.name ? "selected-tool" : ""}><span>{tool.annotations?.readOnlyHint === false ? "WRITE" : "READ"}</span><code>{tool.name}</code><b>{discoveredCount ? "ready" : "—"}</b></div>
                ))}
              </div>
              <button className="xray-button" onClick={() => setContextOpen(true)}>context x-ray <span>see what the model receives ↗</span></button>
            </article>

            <article className={`glass-panel wire-panel ${stage === 0 || stage === 4 ? "lit" : ""}`}>
              <PanelHeading icon="⇄" title="Protocol wire" tag="JSON-RPC 2.0" count={`${requestCount} ↑ ${responseCount} ↓`} />
              <p className="panel-description">The exact envelopes crossing Streamable HTTP. Click any packet for its raw payload.</p>
              <div className="wire-rail">
                <span>CLIENT</span><i /><b className={running ? "packet moving" : "packet"}>◆</b><i /><span>SERVER</span>
              </div>
              <div className="packet-list">
                {events.filter((event) => event.kind === "request" || event.kind === "response").slice(-4).map((event) => (
                  <button key={event.id} onClick={() => setSelected(event)}><span className={event.kind}>{event.kind === "request" ? "↑" : "↓"}</span><code>{event.title}</code><small>{event.latency ? `${event.latency} ms` : "sent"}</small></button>
                ))}
                {!events.length && <div className="empty-state">No packets yet. Run the glassbox to open the wire.</div>}
              </div>
            </article>

            <article className={`glass-panel server-panel ${stage === 5 ? "lit" : ""}`}>
              <PanelHeading icon="▣" title="MCP server" tag="capabilities + handlers" count="online" />
              <p className="panel-description">Exposes tools, validates arguments, accesses the real system, and returns typed content.</p>
              <div className="server-stack">
                <div><span className="server-status" /><p><small>ENDPOINT</small><strong>{activeEndpoint}</strong></p><code>{activeServer ? "workshop" : "demo"}</code></div>
                <div><span>⌁</span><p><small>ACTIVE HANDLER</small><strong>{toolPlan?.tool || "waiting for tools/call"}</strong></p><code>{stage === 5 ? "executing" : "idle"}</code></div>
                <div><span>↳</span><p><small>UPSTREAM</small><strong>{toolPlan?.tool === "weather_current" ? "Open-Meteo" : toolPlan?.tool === "github_repo_summary" ? "GitHub API" : toolPlan?.tool === "workspace_note_create" ? "demo workspace" : "local runtime"}</strong></p><code>{toolResult ? "returned" : "not called"}</code></div>
              </div>
            </article>
          </section>

          <section className="protocol-bus">
            <div className="bus-title"><div><span className="pulse" /> protocol bus</div><p>every decision and packet, as it happens</p><button onClick={() => setEvents([])}>clear</button></div>
            <div className="bus-events">
              {events.length ? events.map((event) => (
                <button key={event.id} onClick={() => setSelected(event)}><time>{event.at}</time><span className={`event-kind ${event.kind}`}>{event.kind}</span><strong>{event.title}</strong><small>{event.subtitle}</small><b>inspect →</b></button>
              )) : <p className="bus-empty"><span>19:42:01</span> INFO glassbox ready · choose a prompt and run the trace</p>}
            </div>
          </section>
        </>
      )}

      {view === "server" && (
        <BuilderPage eyebrow="SERVER WORKSHOP" title="Turn one function into an MCP server." description="Define the contract on the left. The glassbox generates a small modern Streamable HTTP server you can run, inspect, and extend.">
          <WorkshopLesson
            accent="server"
            question="What happens when you create a server?"
            answer="You publish a contract around work your application can already do. The server does not choose the tool—the host does."
            steps={[
              ["1", "Describe", "Name the tool and its input schema"],
              ["2", "Advertise", "Return it when the client lists tools"],
              ["3", "Handle", "Validate tools/call and run your code"],
              ["4", "Return", "Send typed content back to the client"],
            ]}
          />
          <div className="builder-grid">
            <section className="builder-form">
              <BuilderStep number="01" title="Choose your runtime">
                <div className="segmented"><button className={serverLanguage === "typescript" ? "active" : ""} onClick={() => setServerLanguage("typescript")}>TypeScript</button><button className={serverLanguage === "python" ? "active" : ""} onClick={() => setServerLanguage("python")}>Python</button></div>
              </BuilderStep>
              <BuilderStep number="02" title="Describe the tool">
                <label>Tool name<input value={serverTool} onChange={(event) => setServerTool(event.target.value.replace(/[^a-zA-Z0-9_-]/g, "_"))} /></label>
                <label>Description<textarea value={serverDescription} onChange={(event) => setServerDescription(event.target.value)} /></label>
                <label>Required string argument<input value={serverArgument} onChange={(event) => setServerArgument(event.target.value.replace(/[^a-zA-Z0-9_]/g, ""))} /></label>
              </BuilderStep>
              <BuilderStep number="03" title="Declare its risk">
                <button className={`risk-toggle ${serverMutation ? "danger" : "safe"}`} onClick={() => setServerMutation(!serverMutation)}><span>{serverMutation ? "!" : "✓"}</span><div><strong>{serverMutation ? "Mutates data" : "Read only"}</strong><small>{serverMutation ? "Client should require approval" : "Safe to inspect and retry"}</small></div></button>
              </BuilderStep>
              <BuilderStep number="04" title="Connect it">
                <p className="step-copy">Save this live workshop server, then build the client that will discover and call it.</p>
                <button className="use-in-playground" onClick={saveServerToPlayground}>Save server · build its client →</button>
              </BuilderStep>
            </section>
            <CodeWorkbench title={`${serverTool}.${serverLanguage === "python" ? "py" : "ts"}`} code={serverCode} onCopy={() => copyCode(serverCode)} onDownload={() => downloadCode(serverCode, `${serverTool}.${serverLanguage === "python" ? "py" : "ts"}`)} />
          </div>
        </BuilderPage>
      )}

      {view === "client" && (
        <BuilderPage eyebrow="CLIENT WORKSHOP" title="Connect your host to any MCP server." description="Configure a modern client, make its trust boundary explicit, and export a small starter that discovers and calls tools.">
          <WorkshopLesson
            accent="client"
            question="What happens when you create a client?"
            answer="You give the AI host one controlled connection to one server. The client converts host intent into MCP messages and responses back into context."
            steps={[
              ["1", "Connect", "Open HTTP or local stdio transport"],
              ["2", "Discover", "Read server capabilities and tools"],
              ["3", "Protect", "Apply approval and trust policy"],
              ["4", "Route", "Match every response to its request"],
            ]}
          />
          <div className="builder-grid">
            <section className="builder-form">
              <BuilderStep number="01" title="Choose your runtime">
                <div className="segmented"><button className={clientLanguage === "typescript" ? "active" : ""} onClick={() => setClientLanguage("typescript")}>TypeScript</button><button className={clientLanguage === "python" ? "active" : ""} onClick={() => setClientLanguage("python")}>Python</button></div>
              </BuilderStep>
              <BuilderStep number="02" title="Point to the server">
                <label>Streamable HTTP URL<input value={clientUrl} onChange={(event) => setClientUrl(event.target.value)} /></label>
                <div className="transport-note"><span>⇄</span><p><strong>Remote transport</strong><small>Browser clients need HTTPS and server CORS. Local stdio requires a desktop or CLI host.</small></p></div>
              </BuilderStep>
              <BuilderStep number="03" title="Set the approval boundary">
                <div className="segmented approval-options"><button className={clientApproval === "always" ? "active" : ""} onClick={() => setClientApproval("always")}>Always ask</button><button className={clientApproval === "writes" ? "active" : ""} onClick={() => setClientApproval("writes")}>Writes only</button><button className={clientApproval === "never" ? "active" : ""} onClick={() => setClientApproval("never")}>Never</button></div>
              </BuilderStep>
              <BuilderStep number="04" title="Use it">
                <p className="step-copy">Connect this client to the playground. Its URL and approval policy will control the next live trace.</p>
                <button className="use-in-playground" onClick={saveClientToPlayground}>Connect client · open playground →</button>
              </BuilderStep>
            </section>
            <CodeWorkbench title={`client.${clientLanguage === "python" ? "py" : "ts"}`} code={clientCode} onCopy={() => copyCode(clientCode)} onDownload={() => downloadCode(clientCode, `client.${clientLanguage === "python" ? "py" : "ts"}`)} />
          </div>
        </BuilderPage>
      )}

      <footer className="site-footer"><span><i /> MCP Glassbox</span><p>Built to teach the boundary between host, client, wire, and server.</p><div><b>2026-07-28</b><span>JSON-RPC 2.0</span><span>Streamable HTTP</span></div></footer>

      {approval && (
        <div className="modal-backdrop" role="presentation">
          <section className="approval-modal" role="dialog" aria-modal="true" aria-labelledby="approval-title">
            <div className="approval-icon">!</div><span className="modal-kicker">HUMAN IN THE LOOP</span><h2 id="approval-title">Allow this tool call?</h2><p>The model can suggest an action. The host—not the model—owns permission to execute it.</p>
            <div className="approval-tool"><div><small>TOOL</small><code>{approval.tool}</code></div><pre>{pretty(approval.arguments)}</pre></div>
            <div className="approval-reason"><strong>Why this tool?</strong><p>{approval.why}</p></div>
            <div className="modal-actions"><button className="deny" onClick={() => finishApproval(false)}>Deny</button><button className="approve" onClick={() => finishApproval(true)}>Approve once →</button></div>
          </section>
        </div>
      )}

      {selected && (
        <div className="drawer-backdrop" onClick={() => setSelected(null)}>
          <aside className="packet-drawer" onClick={(event) => event.stopPropagation()}>
            <button className="drawer-close" onClick={() => setSelected(null)}>×</button><span className={`drawer-kind ${selected.kind}`}>{selected.kind}</span><h2>{selected.title}</h2><p>{selected.subtitle}</p>
            <div className="receipt-grid"><div><small>TIME</small><strong>{selected.at}</strong></div><div><small>LATENCY</small><strong>{selected.latency ? `${selected.latency} ms` : "—"}</strong></div><div><small>DIRECTION</small><strong>{selected.subtitle.split("·")[0]}</strong></div></div>
            <div className="drawer-section-title"><span>RAW PAYLOAD</span><button onClick={() => copyCode(pretty(selected.payload))}>copy</button></div><pre>{pretty(selected.payload)}</pre>
            <div className="plain-english"><strong>In plain English</strong><p>{selected.kind === "request" ? "The MCP client wrapped an operation in a JSON-RPC request and sent it to the server." : selected.kind === "response" ? "The server matched the request ID and returned a typed result to the client." : selected.kind === "approval" ? "The host enforced a human permission boundary before execution." : "This event happened inside the host or server around the protocol exchange."}</p></div>
          </aside>
        </div>
      )}

      {contextOpen && (
        <div className="modal-backdrop" onClick={() => setContextOpen(false)}>
          <section className="context-modal" onClick={(event) => event.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="context-title">
            <button className="drawer-close" onClick={() => setContextOpen(false)}>×</button><span className="modal-kicker">CONTEXT X-RAY</span><h2 id="context-title">What the model can actually see</h2><p>MCP carries capabilities and results. The host decides which pieces become model context.</p>
            <div className="context-stack"><div><span>01 · SYSTEM</span><pre>You are the reasoning layer inside MCP Glassbox. Select only tools relevant to the user’s request. Never claim a tool ran until its result is returned.</pre></div><div><span>02 · DISCOVERED TOOLS</span><pre>{discoveredCount ? discoveredTools.map((tool) => `${tool.name}(inputSchema)`).join("\n") : "Run a trace to load the server’s tool definitions."}</pre></div><div><span>03 · USER</span><pre>{prompt}</pre></div><div><span>04 · TOOL RESULT</span><pre>{toolResult ? pretty(toolResult) : "No tool result has been injected yet."}</pre></div></div>
          </section>
        </div>
      )}

      {providerOpen && (
        <div className="modal-backdrop" onClick={() => setProviderOpen(false)}>
          <section className="provider-modal" onClick={(event) => event.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="provider-title">
            <button className="drawer-close" onClick={() => setProviderOpen(false)}>×</button><span className="modal-kicker">HOST MODEL</span><h2 id="provider-title">Who should choose the tool?</h2><p>MCP does not provide the model. Your host can use any provider—or this transparent no-key planner.</p>
            <div className="provider-grid">{(["demo", "openai", "anthropic", "openrouter"] as Provider[]).map((item) => <button key={item} className={provider === item ? "active" : ""} onClick={() => setProvider(item)}><span className={`provider-dot ${item}`} /><strong>{item === "demo" ? "Demo planner" : item}</strong><small>{item === "demo" ? "No key · deterministic" : "Session-only key"}</small></button>)}</div>
            {provider !== "demo" && <div className="provider-fields"><label>Model ID<input placeholder="Enter the exact model ID" value={providerModel} onChange={(event) => setProviderModel(event.target.value)} /></label><label>API key<input type="password" placeholder="Held in this tab only" value={providerKey} onChange={(event) => setProviderKey(event.target.value)} /></label><div className="key-note"><span>⌁</span><p><strong>Your key is not stored.</strong><small>It is sent once through the same-origin planner route and then to the provider you selected. Closing this tab clears it.</small></p></div></div>}
            <button className="save-provider" onClick={() => setProviderOpen(false)}>Use {provider === "demo" ? "demo planner" : provider} →</button>
          </section>
        </div>
      )}

      {toast && <div className="toast" role="status">{toast}</div>}
    </main>
  );
}

function PanelHeading({ icon, title, tag, count }: { icon: string; title: string; tag: string; count: string }) {
  return <header className="panel-heading"><span>{icon}</span><div><h2>{title}</h2><small>{tag}</small></div><b>{count}</b></header>;
}

function BuilderPage({ eyebrow, title, description, children }: { eyebrow: string; title: string; description: string; children: React.ReactNode }) {
  return <section className="builder-page"><div className="builder-hero"><span>{eyebrow}</span><h1>{title}</h1><p>{description}</p></div>{children}</section>;
}

function BuilderStep({ number, title, children }: { number: string; title: string; children: React.ReactNode }) {
  return <div className="builder-step"><div className="builder-step-title"><span>{number}</span><h2>{title}</h2></div>{children}</div>;
}

function WorkshopLesson({ accent, question, answer, steps }: { accent: "server" | "client"; question: string; answer: string; steps: readonly (readonly [string, string, string])[] }) {
  return <section className={`workshop-lesson ${accent}`}><div className="lesson-copy"><span>VISUAL WALKTHROUGH</span><h2>{question}</h2><p>{answer}</p></div><div className="lesson-flow">{steps.map(([number, title, note], index) => <div className="lesson-step" key={title}><span>{number}</span><strong>{title}</strong><small>{note}</small>{index < steps.length - 1 && <b>→</b>}</div>)}</div></section>;
}

function CodeWorkbench({ title, code, onCopy, onDownload }: { title: string; code: string; onCopy: () => void; onDownload: () => void }) {
  return <section className="code-workbench"><header><div><i /><i /><i /></div><span>{title}</span><p>generated starter</p></header><pre><code>{code}</code></pre><footer><span><b>✓</b> modern MCP · 2026-07-28</span><div><button onClick={onCopy}>copy code</button><button className="download" onClick={onDownload}>download starter ↓</button></div></footer></section>;
}
