import { isOneOf } from '@zgeoff/std';
import { z } from 'zod';
import { CLIENT_INFO, OLDER_VERSIONS } from '../constants.ts';
import { ServerFaultError } from '../server-fault-error.ts';
import type { ServerLine } from '../types.ts';
import { JSON_HEADERS, buildSessionHeaders } from './build-session-headers.ts';
import { readReply } from './read-reply.ts';
import type { OlderSession } from './types.ts';

const HANDSHAKE_ID = 1;
const MAX_HANDSHAKE_BYTES = 256 * 1024;
const resultSchema = z.object({ protocolVersion: z.string() });

// The handshake of the protocol's older form, which each listing and each call makes for itself. It
// throws when the server refuses it, and nothing was asked of a tool by then.
export async function openSession(line: ServerLine, signal: AbortSignal): Promise<OlderSession> {
  const response = await line.network.fetch(line.url, {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: HANDSHAKE_ID,
      method: 'initialize',
      params: { protocolVersion: OLDER_VERSIONS[0], capabilities: {}, clientInfo: CLIENT_INFO },
    }),
    secret: line.secret,
    maxBytes: MAX_HANDSHAKE_BYTES,
    signal,
  });

  if (!response.ok) {
    await response.body?.cancel();

    throw new ServerFaultError(
      `the server refused to start a session, with status ${response.status}`,
    );
  }

  const reply = await readReply(response, HANDSHAKE_ID);

  const version = resultSchema.safeParse(reply?.result).data?.protocolVersion;

  if (version === undefined || !isOneOf(version, OLDER_VERSIONS)) {
    throw new ServerFaultError('the server speaks no version of the protocol that nixie speaks');
  }

  const session = { version, id: response.headers.get('mcp-session-id') };

  const noted = await line.network.fetch(line.url, {
    method: 'POST',
    headers: { ...JSON_HEADERS, ...buildSessionHeaders(session) },
    body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
    secret: line.secret,
    maxBytes: MAX_HANDSHAKE_BYTES,
    signal,
  });

  await noted.body?.cancel();

  if (!noted.ok) {
    throw new ServerFaultError(`the server broke off its own session, with status ${noted.status}`);
  }

  return session;
}
