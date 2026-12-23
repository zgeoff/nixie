import type { IncomingMessage } from 'node:http';
import { openDecodedBody } from './open-decoded-body.ts';
import { toLimitedStream } from './to-limited-stream.ts';

export interface ReplyLimits {
  readonly isHead: boolean;

  // counted after decompression
  readonly maxBytes: number;
  readonly signal: AbortSignal;
}

const EMPTY_STATUSES: ReadonlySet<number> = new Set([204, 205, 304]);

// What a feature reads: the server's own status and headers, and a body that is decoded, cut off with
// the request, and given up on past its limit.
export function openReply(answer: IncomingMessage, limits: ReplyLimits): Response {
  const status = answer.statusCode ?? 502;
  const statusText = answer.statusMessage ?? '';
  const headers = toHeaders(answer);

  // an empty reply can still name an encoding, which no decoder opens
  const isEmpty = EMPTY_STATUSES.has(status) || headers.get('content-length') === '0';

  if (limits.isHead || isEmpty) {
    answer.resume();

    return new Response(null, { status, statusText, headers: [...headers] });
  }

  const encoding = headers.get('content-encoding')?.trim().toLowerCase() ?? 'identity';
  const body = openDecodedBody(answer, encoding);

  // They describe the body as it was sent.
  if (encoding !== 'identity') {
    headers.delete('content-encoding');
    headers.delete('content-length');
  }

  return new Response(toLimitedStream(body, limits), {
    status,
    statusText,
    headers: [...headers],
  });
}

function toHeaders(answer: IncomingMessage): Headers {
  const headers = new Headers();

  for (const [name, entry] of Object.entries(answer.headers)) {
    for (const text of Array.isArray(entry) ? entry : [entry ?? '']) {
      headers.append(name, text);
    }
  }

  return headers;
}
