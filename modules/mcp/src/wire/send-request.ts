import { SendRefusedError } from '@heynixie/kernel';
import type { JsonObject } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { PROTOCOL_VERSION } from '../constants.ts';
import type { ServerLine } from '../types.ts';
import { readReply } from './read-reply.ts';

export interface ServerRequest {
  readonly method: 'tools/list' | 'tools/call';
  readonly params: JsonObject;

  // The tool that a call names, which the protocol wants in a header too.
  readonly name?: string;
  readonly maxBytes: number;
  readonly signal: AbortSignal;
}

export type Answer =
  | { readonly kind: 'result'; readonly result: JsonObject }
  | { readonly kind: 'error'; readonly message: string };

const REQUEST_ID = 1;

// One request to a server, in the protocol's form with no session. It throws a refusal when the
// server said no, and any other error when nobody can tell what became of it.
export async function sendRequest(line: ServerLine, request: ServerRequest): Promise<Answer> {
  const response = await line.network.fetch(line.url, {
    method: 'POST',
    headers: {
      accept: 'application/json, text/event-stream',
      'content-type': 'application/json',
      'mcp-protocol-version': PROTOCOL_VERSION,
      'mcp-method': request.method,
      ...(request.name === undefined ? {} : { 'mcp-name': request.name }),
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: REQUEST_ID,
      method: request.method,
      params: {
        ...request.params,
        _meta: {
          'io.modelcontextprotocol/protocolVersion': PROTOCOL_VERSION,
          'io.modelcontextprotocol/clientInfo': { name: 'nixie', version: '2' },
          'io.modelcontextprotocol/clientCapabilities': {},
        },
      },
    }),
    secret: line.key,
    maxBytes: request.maxBytes,
    signal: request.signal,
  });

  if (!response.ok) {
    await response.body?.cancel();

    throw buildStatusError(response.status);
  }

  const reply = await readReply(response, REQUEST_ID);

  if (reply?.error !== undefined) {
    return { kind: 'error', message: reply.error.message };
  }

  if (reply?.result === undefined) {
    throw new Error('the server sent no reply that nixie can read');
  }

  return { kind: 'result', result: reply.result };
}

// A server checks the key first, so a wrong one changed nothing. After any other refusal nobody can
// tell, because a server can act before it says no.
function buildStatusError(status: number): Error {
  return match(status)
    .when(
      (code) => code === 401 || code === 403,
      () => new SendRefusedError('the server refused the key'),
    )
    .when(
      (code) => code >= 300 && code < 400,
      () =>
        new SendRefusedError('the server sent nixie to another address, which it never follows', {
          mayHaveChanged: true,
        }),
    )
    .when(
      (code) => code >= 400 && code < 500,
      (code) =>
        new SendRefusedError(`the server refused the request with status ${code}`, {
          mayHaveChanged: true,
        }),
    )
    .otherwise((code) => new Error(`the server answered with status ${code}`));
}
