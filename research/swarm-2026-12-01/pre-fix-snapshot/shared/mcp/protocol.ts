/**
 * The Model Context Protocol, the part of it this app speaks, with no transport
 * in it.
 *
 * MCP is JSON-RPC 2.0 with a small vocabulary: a handshake, a list of tools
 * the client may call, a list of resources it may read. This module turns a
 * message (or a batch of them) into the reply, given a set of tools and
 * resources, and knows nothing about HTTP, stdio or Electron — which is what
 * lets a test drive the whole conversation in memory, and what keeps the
 * server file in electron/ down to sockets and auth.
 *
 * Written by hand rather than pulled from the reference SDK. The SDK would
 * have been fine; what it costs here is a dependency with install scripts in a
 * tree where installs are gated, and a second copy of a schema validator the
 * tools do not need. The protocol surface used is small enough to own.
 */

export type JsonRpcId = string | number | null;

export interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: JsonRpcId;
  method: string;
  params?: unknown;
}

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: JsonRpcId;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

/** A JSON Schema fragment, as far as the tools here use one. */
export interface JsonSchema {
  type?: string | string[];
  description?: string;
  properties?: Record<string, JsonSchema>;
  required?: string[];
  enum?: unknown[];
  items?: JsonSchema;
  minimum?: number;
  maximum?: number;
  additionalProperties?: boolean | JsonSchema;
  default?: unknown;
}

/** MCP tool annotations: hints a client may use to decide what needs confirming. */
export interface ToolAnnotations {
  title?: string;
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
  openWorldHint?: boolean;
}

export interface McpTool {
  name: string;
  /** What the tool does and when to use it — this is what the AI reads. */
  description: string;
  inputSchema: JsonSchema;
  /** The shape of structuredContent on success, when the tool publishes one. */
  outputSchema?: JsonSchema;
  annotations?: ToolAnnotations;
  /** Throw to fail the call; the message reaches the AI as an error result. */
  handler: (args: Record<string, unknown>, ctx: CallContext) => Promise<unknown> | unknown;
}

export interface McpResource {
  uri: string;
  name: string;
  description: string;
  mimeType: string;
  read: () => Promise<string> | string;
}

export interface CallContext {
  /** The client's self-reported name from `initialize`, when it gave one. */
  client: string | null;
}

export interface DispatcherOptions {
  serverInfo: { name: string; version: string };
  /** Shown to the AI at handshake — the house rules. */
  instructions: string;
  tools: McpTool[];
  resources: McpResource[];
  /** Called on every tools/call, for the status page's counters. */
  onCall?: (tool: string, ok: boolean, client: string | null) => void;
}

/** The protocol revisions this server will agree to. Newest first. */
export const PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'] as const;

const PARSE_ERROR = -32700;
const INVALID_REQUEST = -32600;
const METHOD_NOT_FOUND = -32601;
const INVALID_PARAMS = -32602;
const INTERNAL_ERROR = -32603;

export class McpDispatcher {
  private client: string | null = null;
  private readonly tools = new Map<string, McpTool>();
  private readonly resources = new Map<string, McpResource>();

  constructor(private readonly opts: DispatcherOptions) {
    for (const t of opts.tools) this.tools.set(t.name, t);
    for (const r of opts.resources) this.resources.set(r.uri, r);
  }

  /** The client name learned at the handshake, for the status page. */
  get clientName(): string | null {
    return this.client;
  }

  /**
   * Handle one message or a batch. Returns the reply to send, or null when
   * nothing needs sending (notifications only). A batch replies with a batch.
   */
  async handle(body: unknown): Promise<JsonRpcResponse | JsonRpcResponse[] | null> {
    if (Array.isArray(body)) {
      if (body.length === 0) return errorResponse(null, INVALID_REQUEST, 'Empty batch.');
      const replies: JsonRpcResponse[] = [];
      for (const m of body) {
        const r = await this.handleOne(m);
        if (r) replies.push(r);
      }
      return replies.length ? replies : null;
    }
    return this.handleOne(body);
  }

  /** Parse raw text and handle it; a parse failure is itself a reply. */
  async handleText(text: string): Promise<JsonRpcResponse | JsonRpcResponse[] | null> {
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      return errorResponse(null, PARSE_ERROR, 'The request body is not JSON.');
    }
    return this.handle(body);
  }

  private async handleOne(m: unknown): Promise<JsonRpcResponse | null> {
    if (!m || typeof m !== 'object' || (m as JsonRpcRequest).jsonrpc !== '2.0' || typeof (m as JsonRpcRequest).method !== 'string') {
      const id = m && typeof m === 'object' && 'id' in (m as object) ? ((m as JsonRpcRequest).id ?? null) : null;
      return errorResponse(id, INVALID_REQUEST, 'Not a JSON-RPC 2.0 request.');
    }
    const req = m as JsonRpcRequest;
    const isNotification = req.id === undefined;
    const id = req.id ?? null;
    const params = (req.params && typeof req.params === 'object' ? req.params : {}) as Record<string, unknown>;

    try {
      // Notifications get no reply, whatever they say.
      if (req.method.startsWith('notifications/')) {
        return null;
      }
      let result: unknown;
      switch (req.method) {
        case 'initialize':
          result = this.initialize(params);
          break;
        case 'ping':
          result = {};
          break;
        case 'tools/list':
          result = {
            tools: [...this.tools.values()].map((t) => ({
              name: t.name,
              description: t.description,
              inputSchema: t.inputSchema,
              ...(t.outputSchema ? { outputSchema: t.outputSchema } : {}),
              ...(t.annotations ? { annotations: t.annotations } : {}),
            })),
          };
          break;
        case 'tools/call':
          result = await this.callTool(params);
          break;
        case 'resources/list':
          result = {
            resources: [...this.resources.values()].map((r) => ({ uri: r.uri, name: r.name, description: r.description, mimeType: r.mimeType })),
          };
          break;
        case 'resources/templates/list':
          result = { resourceTemplates: [] };
          break;
        case 'resources/read':
          result = await this.readResource(params);
          break;
        case 'prompts/list':
          result = { prompts: [] };
          break;
        case 'logging/setLevel':
          result = {};
          break;
        default:
          return isNotification ? null : errorResponse(id, METHOD_NOT_FOUND, `Unknown method: ${req.method}`);
      }
      return isNotification ? null : { jsonrpc: '2.0', id, result };
    } catch (err) {
      if (err instanceof ProtocolError) return isNotification ? null : errorResponse(id, err.code, err.message, err.data);
      return isNotification ? null : errorResponse(id, INTERNAL_ERROR, (err as Error)?.message ?? String(err));
    }
  }

  private initialize(params: Record<string, unknown>): unknown {
    const asked = typeof params.protocolVersion === 'string' ? params.protocolVersion : '';
    const version = (PROTOCOL_VERSIONS as readonly string[]).includes(asked) ? asked : PROTOCOL_VERSIONS[0];
    const info = params.clientInfo as { name?: unknown; version?: unknown } | undefined;
    if (info && typeof info.name === 'string') {
      this.client = typeof info.version === 'string' ? `${info.name} ${info.version}` : info.name;
    }
    return {
      protocolVersion: version,
      capabilities: {
        tools: { listChanged: false },
        resources: { subscribe: false, listChanged: false },
        prompts: { listChanged: false },
      },
      serverInfo: this.opts.serverInfo,
      instructions: this.opts.instructions,
    };
  }

  private async callTool(params: Record<string, unknown>): Promise<unknown> {
    const name = typeof params.name === 'string' ? params.name : '';
    const tool = this.tools.get(name);
    if (!tool) throw new ProtocolError(INVALID_PARAMS, `Unknown tool: ${name || '(none)'}`);
    const args = (params.arguments && typeof params.arguments === 'object' ? params.arguments : {}) as Record<string, unknown>;
    const problem = validateArgs(tool.inputSchema, args);
    if (problem) {
      this.opts.onCall?.(name, false, this.client);
      return toolError(new ToolError('INVALID_ARGUMENTS', `Invalid arguments for ${name}: ${problem}`));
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

  private async readResource(params: Record<string, unknown>): Promise<unknown> {
    const uri = typeof params.uri === 'string' ? params.uri : '';
    const r = this.resources.get(uri);
    if (!r) throw new ProtocolError(INVALID_PARAMS, `Unknown resource: ${uri || '(none)'}`);
    const text = await r.read();
    return { contents: [{ uri: r.uri, mimeType: r.mimeType, text }] };
  }
}

class ProtocolError extends Error {
  constructor(
    readonly code: number,
    message: string,
    readonly data?: unknown,
  ) {
    super(message);
  }
}

function errorResponse(id: JsonRpcId, code: number, message: string, data?: unknown): JsonRpcResponse {
  return { jsonrpc: '2.0', id, error: data === undefined ? { code, message } : { code, message, data } };
}

/**
 * A tool's return, in the shape the client renders: the JSON as text for
 * models that read text, and the same object as structured content for
 * clients that can use it. A plain string goes through as is.
 */
/**
 * A tool that needs to show the AI a picture returns this instead of JSON: the
 * content blocks go out as they are (MCP `image` blocks are base64 + MIME).
 */
export interface ToolContent {
  __content: Array<{ type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string }>;
}

function isToolContent(out: unknown): out is ToolContent {
  return !!out && typeof out === 'object' && Array.isArray((out as ToolContent).__content);
}

function toolResult(out: unknown): unknown {
  if (isToolContent(out)) return { content: out.__content, isError: false };
  if (typeof out === 'string') return { content: [{ type: 'text', text: out }], isError: false };
  const text = JSON.stringify(out ?? null, null, 2);
  return {
    content: [{ type: 'text', text }],
    ...(out && typeof out === 'object' && !Array.isArray(out) ? { structuredContent: out } : {}),
    isError: false,
  };
}

/**
 * A tool failure a program can branch on. `code` is stable across releases;
 * the message is for people and may change. `retryable` says whether the
 * same call can succeed later without anything else changing (a table that
 * reloaded, a turn not yet arrived) as opposed to needing a different call or
 * the user (a permission, a stale turn).
 */
export type ToolErrorCode =
  | 'NOT_CONNECTED'
  | 'NOT_HERO_TURN'
  | 'STALE_TURN'
  | 'READ_BLOCKED'
  | 'NOT_ALLOWED'
  | 'NOT_LICENSED'
  | 'AUTOPILOT_RUNNING'
  | 'LEASE_HELD'
  | 'BAD_SIZE'
  | 'NO_CONTROL'
  | 'ALL_IN_BLOCKED'
  | 'TOO_LATE'
  | 'CLICK_FAILED'
  | 'BUSY'
  | 'NOT_FOUND'
  | 'INVALID_ARGUMENTS'
  | 'UNSUPPORTED'
  | 'INTERNAL';

const RETRYABLE: ReadonlySet<ToolErrorCode> = new Set(['NOT_CONNECTED', 'NOT_HERO_TURN', 'READ_BLOCKED', 'BUSY', 'CLICK_FAILED']);

export class ToolError extends Error {
  constructor(
    readonly code: ToolErrorCode,
    message: string,
    readonly data?: Record<string, unknown>,
  ) {
    super(message);
  }
}

/** A code for an error thrown as plain text, from what it says. */
export function classifyError(message: string): ToolErrorCode {
  if (/not connected|lost the poker table|no tab matching|table frame/i.test(message)) return 'NOT_CONNECTED';
  if (/not the hero's turn|not your turn/i.test(message)) return 'NOT_HERO_TURN';
  if (/read is not usable/i.test(message)) return 'READ_BLOCKED';
  if (/may not act|may not edit|allow actions|allow strategy edits/i.test(message)) return 'NOT_ALLOWED';
  if (/licen[cs]e/i.test(message)) return 'NOT_LICENSED';
  if (/autopilot is running|while the autopilot/i.test(message)) return 'AUTOPILOT_RUNNING';
  if (/too late/i.test(message)) return 'TOO_LATE';
  if (/allow all-ins/i.test(message)) return 'ALL_IN_BLOCKED';
  if (/no sizing control|no amount box/i.test(message)) return 'NO_CONTROL';
  if (/need a positive sizeBB|minimum (bet|raise)|outside the box's limits/i.test(message)) return 'BAD_SIZE';
  if (/could not find an enabled|clicked so far/i.test(message)) return 'CLICK_FAILED';
  if (/already running|already analysing/i.test(message)) return 'BUSY';
  if (/^no (profile|session|screen-reader)|unknown tool|no capture/i.test(message)) return 'NOT_FOUND';
  return 'INTERNAL';
}

function toolError(err: unknown): unknown {
  const message = (err as Error)?.message ?? String(err);
  const code = err instanceof ToolError ? err.code : classifyError(message);
  const data = err instanceof ToolError ? err.data : undefined;
  const error = { code, message, retryable: RETRYABLE.has(code), ...(data ? { data } : {}) };
  return { content: [{ type: 'text', text: `[${code}] ${message}` }], structuredContent: { error }, isError: true };
}

/**
 * Enough of JSON Schema to catch the mistakes an AI actually makes: a missing
 * required field, a string where a number was wanted, a value outside its
 * enum or range. Returns the first problem as a sentence, or null.
 */
export function validateArgs(schema: JsonSchema, args: Record<string, unknown>, at = ''): string | null {
  const props = schema.properties ?? {};
  for (const key of schema.required ?? []) {
    if (args[key] === undefined) return `"${at}${key}" is required`;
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

function validateValue(s: JsonSchema, value: unknown, at: string): string | null {
  if (value === undefined || value === null) return null;
  const types = s.type === undefined ? [] : Array.isArray(s.type) ? s.type : [s.type];
  if (types.length) {
    const actual = Array.isArray(value) ? 'array' : value === null ? 'null' : typeof value;
    const okType = types.some((t) => (t === 'integer' ? typeof value === 'number' && Number.isInteger(value) : t === actual));
    if (!okType) return `"${at}" should be ${types.join(' or ')}, got ${actual}`;
  }
  if (s.enum && !s.enum.some((e) => e === value)) return `"${at}" must be one of ${s.enum.map((e) => JSON.stringify(e)).join(', ')}`;
  if (typeof value === 'number') {
    if (s.minimum !== undefined && value < s.minimum) return `"${at}" must be at least ${s.minimum}`;
    if (s.maximum !== undefined && value > s.maximum) return `"${at}" must be at most ${s.maximum}`;
  }
  if (Array.isArray(value) && s.items) {
    for (let i = 0; i < value.length; i++) {
      const p = validateValue(s.items, value[i], `${at}[${i}]`);
      if (p) return p;
    }
  }
  if (value && typeof value === 'object' && !Array.isArray(value) && s.properties) {
    return validateArgs(s, value as Record<string, unknown>, `${at}.`);
  }
  return null;
}
