var __defProp = Object.defineProperty;
var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
var __publicField = (obj, key, value) => __defNormalProp(obj, typeof key !== "symbol" ? key + "" : key, value);

// shared/mcp/protocol.ts
var PROTOCOL_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];
var PARSE_ERROR = -32700;
var INVALID_REQUEST = -32600;
var METHOD_NOT_FOUND = -32601;
var INVALID_PARAMS = -32602;
var INTERNAL_ERROR = -32603;
var McpDispatcher = class {
  constructor(opts) {
    this.opts = opts;
    __publicField(this, "client", null);
    __publicField(this, "tools", /* @__PURE__ */ new Map());
    __publicField(this, "resources", /* @__PURE__ */ new Map());
    for (const t of opts.tools) this.tools.set(t.name, t);
    for (const r of opts.resources) this.resources.set(r.uri, r);
  }
  /** The client name learned at the handshake, for the status page. */
  get clientName() {
    return this.client;
  }
  /**
   * Handle one message or a batch. Returns the reply to send, or null when
   * nothing needs sending (notifications only). A batch replies with a batch.
   */
  async handle(body) {
    if (Array.isArray(body)) {
      if (body.length === 0) return errorResponse(null, INVALID_REQUEST, "Empty batch.");
      const replies = [];
      for (const m of body) {
        const r = await this.handleOne(m);
        if (r) replies.push(r);
      }
      return replies.length ? replies : null;
    }
    return this.handleOne(body);
  }
  /** Parse raw text and handle it; a parse failure is itself a reply. */
  async handleText(text) {
    let body;
    try {
      body = JSON.parse(text);
    } catch {
      return errorResponse(null, PARSE_ERROR, "The request body is not JSON.");
    }
    return this.handle(body);
  }
  async handleOne(m) {
    if (!m || typeof m !== "object" || m.jsonrpc !== "2.0" || typeof m.method !== "string") {
      const id2 = m && typeof m === "object" && "id" in m ? m.id ?? null : null;
      return errorResponse(id2, INVALID_REQUEST, "Not a JSON-RPC 2.0 request.");
    }
    const req = m;
    const isNotification = req.id === void 0;
    const id = req.id ?? null;
    const params = req.params && typeof req.params === "object" ? req.params : {};
    try {
      if (req.method.startsWith("notifications/")) {
        return null;
      }
      let result;
      switch (req.method) {
        case "initialize":
          result = this.initialize(params);
          break;
        case "ping":
          result = {};
          break;
        case "tools/list":
          result = {
            tools: [...this.tools.values()].map((t) => ({
              name: t.name,
              description: t.description,
              inputSchema: t.inputSchema,
              ...t.outputSchema ? { outputSchema: t.outputSchema } : {},
              ...t.annotations ? { annotations: t.annotations } : {}
            }))
          };
          break;
        case "tools/call":
          result = await this.callTool(params);
          break;
        case "resources/list":
          result = {
            resources: [...this.resources.values()].map((r) => ({ uri: r.uri, name: r.name, description: r.description, mimeType: r.mimeType }))
          };
          break;
        case "resources/templates/list":
          result = { resourceTemplates: [] };
          break;
        case "resources/read":
          result = await this.readResource(params);
          break;
        case "prompts/list":
          result = { prompts: [] };
          break;
        case "logging/setLevel":
          result = {};
          break;
        default:
          return isNotification ? null : errorResponse(id, METHOD_NOT_FOUND, `Unknown method: ${req.method}`);
      }
      return isNotification ? null : { jsonrpc: "2.0", id, result };
    } catch (err) {
      if (err instanceof ProtocolError) return isNotification ? null : errorResponse(id, err.code, err.message, err.data);
      return isNotification ? null : errorResponse(id, INTERNAL_ERROR, err?.message ?? String(err));
    }
  }
  initialize(params) {
    const asked = typeof params.protocolVersion === "string" ? params.protocolVersion : "";
    const version = PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0];
    const info = params.clientInfo;
    if (info && typeof info.name === "string") {
      this.client = typeof info.version === "string" ? `${info.name} ${info.version}` : info.name;
    }
    return {
      protocolVersion: version,
      capabilities: {
        tools: { listChanged: false },
        resources: { subscribe: false, listChanged: false },
        prompts: { listChanged: false }
      },
      serverInfo: this.opts.serverInfo,
      instructions: this.opts.instructions
    };
  }
  async callTool(params) {
    const name = typeof params.name === "string" ? params.name : "";
    const tool = this.tools.get(name);
    if (!tool) throw new ProtocolError(INVALID_PARAMS, `Unknown tool: ${name || "(none)"}`);
    const args = params.arguments && typeof params.arguments === "object" ? params.arguments : {};
    const problem = validateArgs(tool.inputSchema, args);
    if (problem) {
      this.opts.onCall?.(name, false, this.client);
      return toolError(new ToolError("INVALID_ARGUMENTS", `Invalid arguments for ${name}: ${problem}`));
    }
    try {
      const out = await tool.handler(args, { client: this.client });
      this.opts.onCall?.(name, true, this.client);
      return toolResult(out);
    } catch (err) {
      this.opts.onCall?.(name, false, this.client);
      return toolError(err);
    }
  }
  async readResource(params) {
    const uri = typeof params.uri === "string" ? params.uri : "";
    const r = this.resources.get(uri);
    if (!r) throw new ProtocolError(INVALID_PARAMS, `Unknown resource: ${uri || "(none)"}`);
    const text = await r.read();
    return { contents: [{ uri: r.uri, mimeType: r.mimeType, text }] };
  }
};
var ProtocolError = class extends Error {
  constructor(code, message, data) {
    super(message);
    this.code = code;
    this.data = data;
  }
};
function errorResponse(id, code, message, data) {
  return { jsonrpc: "2.0", id, error: data === void 0 ? { code, message } : { code, message, data } };
}
function isToolContent(out) {
  return !!out && typeof out === "object" && Array.isArray(out.__content);
}
function toolResult(out) {
  if (isToolContent(out)) return { content: out.__content, isError: false };
  if (typeof out === "string") return { content: [{ type: "text", text: out }], isError: false };
  const text = JSON.stringify(out ?? null, null, 2);
  return {
    content: [{ type: "text", text }],
    ...out && typeof out === "object" && !Array.isArray(out) ? { structuredContent: out } : {},
    isError: false
  };
}
var RETRYABLE = /* @__PURE__ */ new Set(["NOT_CONNECTED", "NOT_HERO_TURN", "READ_BLOCKED", "BUSY", "CLICK_FAILED"]);
var ToolError = class extends Error {
  constructor(code, message, data) {
    super(message);
    this.code = code;
    this.data = data;
  }
};
function classifyError(message) {
  if (/not connected|lost the poker table|no tab matching|table frame/i.test(message)) return "NOT_CONNECTED";
  if (/not the hero's turn|not your turn/i.test(message)) return "NOT_HERO_TURN";
  if (/read is not usable/i.test(message)) return "READ_BLOCKED";
  if (/may not act|may not edit|allow actions|allow strategy edits/i.test(message)) return "NOT_ALLOWED";
  if (/licen[cs]e/i.test(message)) return "NOT_LICENSED";
  if (/autopilot is running|while the autopilot/i.test(message)) return "AUTOPILOT_RUNNING";
  if (/too late/i.test(message)) return "TOO_LATE";
  if (/allow all-ins/i.test(message)) return "ALL_IN_BLOCKED";
  if (/no sizing control|no amount box/i.test(message)) return "NO_CONTROL";
  if (/need a positive sizeBB|minimum (bet|raise)|outside the box's limits/i.test(message)) return "BAD_SIZE";
  if (/could not find an enabled|clicked so far/i.test(message)) return "CLICK_FAILED";
  if (/already running|already analysing/i.test(message)) return "BUSY";
  if (/^no (profile|session|screen-reader)|unknown tool|no capture/i.test(message)) return "NOT_FOUND";
  return "INTERNAL";
}
function toolError(err) {
  const message = err?.message ?? String(err);
  const code = err instanceof ToolError ? err.code : classifyError(message);
  const data = err instanceof ToolError ? err.data : void 0;
  const error = { code, message, retryable: RETRYABLE.has(code), ...data ? { data } : {} };
  return { content: [{ type: "text", text: `[${code}] ${message}` }], structuredContent: { error }, isError: true };
}
function validateArgs(schema, args, at = "") {
  const props = schema.properties ?? {};
  for (const key of schema.required ?? []) {
    if (args[key] === void 0) return `"${at}${key}" is required`;
  }
  for (const [key, value] of Object.entries(args)) {
    const s = props[key];
    if (!s) {
      if (schema.additionalProperties === false) return `"${at}${key}" is not a known field`;
      continue;
    }
    const problem = validateValue(s, value, `${at}${key}`);
    if (problem) return problem;
  }
  return null;
}
function validateValue(s, value, at) {
  if (value === void 0 || value === null) return null;
  const types = s.type === void 0 ? [] : Array.isArray(s.type) ? s.type : [s.type];
  if (types.length) {
    const actual = Array.isArray(value) ? "array" : value === null ? "null" : typeof value;
    const okType = types.some((t) => t === "integer" ? typeof value === "number" && Number.isInteger(value) : t === actual);
    if (!okType) return `"${at}" should be ${types.join(" or ")}, got ${actual}`;
  }
  if (s.enum && !s.enum.some((e) => e === value)) return `"${at}" must be one of ${s.enum.map((e) => JSON.stringify(e)).join(", ")}`;
  if (typeof value === "number") {
    if (s.minimum !== void 0 && value < s.minimum) return `"${at}" must be at least ${s.minimum}`;
    if (s.maximum !== void 0 && value > s.maximum) return `"${at}" must be at most ${s.maximum}`;
  }
  if (Array.isArray(value) && s.items) {
    for (let i = 0; i < value.length; i++) {
      const p = validateValue(s.items, value[i], `${at}[${i}]`);
      if (p) return p;
    }
  }
  if (value && typeof value === "object" && !Array.isArray(value) && s.properties) {
    return validateArgs(s, value, `${at}.`);
  }
  return null;
}
export {
  McpDispatcher,
  PROTOCOL_VERSIONS,
  ToolError,
  classifyError,
  validateArgs
};
