import type { JsonObject } from '@heynixie/kernel';
import { CLIENT_INFO, PROTOCOL_VERSION } from '../constants.ts';
import { ServerFaultError } from '../server-fault-error.ts';
import type { ServerLine } from '../types.ts';
import { JSON_HEADERS, buildSessionHeaders } from './build-session-headers.ts';
import { parseErrorBody, readReply } from './read-reply.ts';
import type { ReplyError } from './read-reply.ts';
import type { OlderSession } from './types.ts';

export interface ServerRequest {
  readonly method: 'tools/list' | 'tools/call';
  readonly params: JsonObject;

  // The tool that a call names, which the current form wants in a header too.
  readonly name?: string;
  readonly maxBytes: number;
  readonly signal: AbortSignal;

  // The handshake that this request follows, or null for the current form, which has none.
  readonly session: OlderSession | null;

  // Which request of its listing or its call this is, from 0. A session takes each ID once.
  readonly index: number;
}

export type Answer =
  | { readonly kind: 'result'; readonly result: Readonly<Record<string, unknown>> }
  | { readonly kind: 'error'; readonly error: ReplyError }

  // The status was no success. The body may still hold an error of the protocol.
  | { readonly kind: 'status'; readonly status: number; readonly error: ReplyError | null };

// The handshake takes the one before.
const FIRST_ID = 2;

const META = {
  'io.modelcontextprotocol/protocolVersion': PROTOCOL_VERSION,
  'io.modelcontextprotocol/clientInfo': CLIENT_INFO,
  'io.modelcontextprotocol/clientCapabilities': {},
} as const;

// One request to a server, in the form that its session says. It throws when nobody can tell what
// became of the request.
export async function sendRequest(line: ServerLine, request: ServerRequest): Promise<Answer> {
  const id = FIRST_ID + request.index;

  const response = await line.network.fetch(line.url, {
    method: 'POST',
    headers: { ...JSON_HEADERS, ...buildHeaders(request) },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id,
      method: request.method,
      params: request.session === null ? { ...request.params, _meta: META } : request.params,
    }),
    secret: line.secret,
    maxBytes: request.maxBytes,
    signal: request.signal,
  });

  if (!response.ok) {
    const text = await response.text();

    return { kind: 'status', status: response.status, error: parseErrorBody(text) };
  }

  const reply = await readReply(response, id);

  if (reply?.error !== undefined) {
    return { kind: 'error', error: reply.error };
  }

  if (reply?.result === undefined) {
    throw new ServerFaultError('the server sent no reply that nixie can read');
  }

  return { kind: 'result', result: reply.result };
}

function buildHeaders(request: ServerRequest): Record<string, string> {
  return request.session === null
    ? {
        'mcp-protocol-version': PROTOCOL_VERSION,
        'mcp-method': request.method,
        ...(request.name === undefined ? {} : { 'mcp-name': request.name }),
      }
    : buildSessionHeaders(request.session);
}
