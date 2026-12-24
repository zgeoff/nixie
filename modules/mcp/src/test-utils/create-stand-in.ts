import type { JsonObject, JsonValue } from '@heynixie/kernel';
import { z } from 'zod';

export interface StandInCall {
  readonly input: JsonValue;
  readonly authorization: string;
}

export interface StandInTool {
  // The tool as the server lists it, such as its name, its form and its hints.
  readonly listing: JsonObject;

  // The result of a call, which may repeat the header that carried the key.
  readonly answer: (call: StandInCall) => JsonObject;
}

export interface StandInRequest {
  readonly method: string;

  // The tool that a call names, or null.
  readonly tool: string | null;
}

export interface StandInOptions {
  readonly key: string;
  readonly tools: readonly StandInTool[];

  // The form of the protocol that it takes, and it refuses the other. The current one by default.
  readonly speaks?: 'current' | 'older';

  // What it says of itself to a request with no key, such as where it is described.
  readonly challenge?: string;
}

export interface StandIn {
  // Each request that carried the right key, in order.
  readonly requests: readonly StandInRequest[];

  // How many requests carried a wrong key or none.
  readonly countRefused: () => number;
  readonly setTools: (tools: readonly StandInTool[]) => void;
  readonly setKey: (key: string) => void;
  readonly answerRequest: (request: Request) => Promise<Response>;
}

const requestSchema = z.object({
  id: z.number().optional(),
  method: z.string(),
  params: z.object({ name: z.string().optional(), arguments: z.json().optional() }).default({}),
});

type Asked = z.output<typeof requestSchema>;

// An MCP server in memory that takes one key. It answers a listing as JSON, and a call as an event
// stream with a notice first.
export function createStandIn(options: StandInOptions): StandIn {
  const requests: StandInRequest[] = [];
  const speaks = options.speaks ?? 'current';
  const current = { key: options.key, tools: options.tools };
  let refused = 0;

  const answerTool = (asked: Asked, authorization: string): JsonObject => {
    if (asked.method === 'tools/list') {
      return { result: { tools: current.tools.map((tool) => tool.listing) } };
    }

    const tool = current.tools.find((one) => one.listing['name'] === asked.params.name);

    return tool === undefined
      ? { error: { code: -32_602, message: `no tool ${String(asked.params.name)}` } }
      : { result: tool.answer({ input: asked.params.arguments ?? null, authorization }) };
  };

  const answerRequest = async (request: Request): Promise<Response> => {
    const authorization = request.headers.get('authorization') ?? '';

    if (authorization !== `Bearer ${current.key}`) {
      refused += 1;

      return new Response('no', {
        status: 401,
        ...(options.challenge === undefined
          ? {}
          : { headers: { 'www-authenticate': options.challenge } }),
      });
    }

    const sent: unknown = await request.json();

    const asked = requestSchema.parse(sent);

    requests.push({ method: asked.method, tool: asked.params.name ?? null });

    const odd =
      speaks === 'older' ? answerHandshake(request, asked) : findHeaderFault(request, asked);

    if (odd !== null) {
      return odd;
    }

    const reply = { jsonrpc: '2.0', id: asked.id ?? null, ...answerTool(asked, authorization) };

    if (asked.method === 'tools/list') {
      return new Response(toEscapedJSON(reply), {
        headers: { 'content-type': 'application/json' },
      });
    }

    const notice = { jsonrpc: '2.0', method: 'notifications/message', params: {} };

    // A server may ask something of nixie on the stream, with an ID that matches the call's.
    const question = { jsonrpc: '2.0', id: asked.id ?? null, method: 'roots/list' };
    const events = speaks === 'older' ? [notice, question, reply] : [notice, reply];

    return new Response(
      events.map((event) => `event: message\ndata: ${toEscapedJSON(event)}\n\n`).join(''),
      { headers: { 'content-type': 'text/event-stream' } },
    );
  };

  return {
    requests,
    countRefused: () => refused,
    setTools: (tools) => {
      current.tools = tools;
    },
    setKey: (key) => {
      current.key = key;
    },
    answerRequest,
  };
}

const SESSION_ID = 'orchard-session-1';
const OLDER_VERSION = '2025-06-18';

// Every request but the handshake needs the session that the handshake gave.
function answerHandshake(request: Request, asked: Asked): Response | null {
  if (asked.method === 'initialize') {
    return Response.json(
      {
        jsonrpc: '2.0',
        id: asked.id ?? null,
        result: {
          protocolVersion: OLDER_VERSION,
          capabilities: { tools: {} },
          serverInfo: { name: 'orchard', version: '1' },
        },
      },
      { headers: { 'mcp-session-id': SESSION_ID } },
    );
  }

  if (
    request.headers.get('mcp-session-id') !== SESSION_ID ||
    request.headers.get('mcp-protocol-version') !== OLDER_VERSION
  ) {
    return Response.json(
      {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32_000, message: 'Bad Request: Server not initialized' },
      },
      { status: 400 },
    );
  }

  return asked.method === 'notifications/initialized' ? new Response(null, { status: 202 }) : null;
}

// The protocol has a server refuse a request whose headers say something else than its body.
function findHeaderFault(request: Request, asked: Asked): Response | null {
  const isMatching =
    request.headers.get('mcp-method') === asked.method &&
    request.headers.get('mcp-name') === (asked.params.name ?? null);

  return isMatching
    ? null
    : Response.json(
        {
          jsonrpc: '2.0',
          id: asked.id ?? null,
          error: { code: -32_020, message: 'the headers and the body differ' },
        },
        { status: 400 },
      );
}

// JSON with each letter p as an escape, as a server may write it, so a value that a reader looks for in
// the bytes is there in another form.
function toEscapedJSON(value: unknown): string {
  // 112 is the code of p, a letter that no word of JSON itself has.
  const code = (112).toString(16).padStart(4, '0');

  return JSON.stringify(value).replaceAll('p', `\\u${code}`);
}
