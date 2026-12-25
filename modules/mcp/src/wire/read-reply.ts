import { isRecord } from '@zgeoff/std';
import { z } from 'zod';

const replyErrorSchema = z.object({
  code: z.number(),
  message: z.string(),
  data: z.unknown().optional(),
});

export type ReplyError = z.infer<typeof replyErrorSchema>;

const replySchema = z.object({
  jsonrpc: z.literal('2.0'),
  id: z.number(),

  // Whoever asked reads the parts, because one that is too deep to read should cost only itself.
  result: z.record(z.string(), z.unknown()).optional(),
  error: replyErrorSchema.optional(),
});

export type Reply = z.infer<typeof replySchema>;

// The reply to one request, from a JSON body or from an event stream. A stream may carry notices
// first, and may stay open after the reply, so reading stops at the reply. Null when there is none.
export async function readReply(response: Response, id: number): Promise<Reply | null> {
  const type = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();

  if (type === 'application/json') {
    const text = await response.text();

    return parseReply(text, id);
  }

  if (type !== 'text/event-stream' || response.body === null) {
    await response.body?.cancel();

    return null;
  }

  for await (const data of readEvents(response.body)) {
    const reply = parseReply(data, id);

    if (reply !== null) {
      return reply;
    }
  }

  return null;
}

// The error in the body of a reply whose status is no success, or null. A server that could not read the
// request names no ID.
export function parseErrorBody(text: string): ReplyError | null {
  const value = parseJSON(text);

  return isRecord(value) ? (replyErrorSchema.safeParse(value['error']).data ?? null) : null;
}

function parseReply(text: string, id: number): Reply | null {
  const value = parseJSON(text);

  // A server may send requests of its own on the stream, with an ID that it chose.
  if (!isRecord(value) || value['id'] !== id || 'method' in value) {
    return null;
  }

  return replySchema.safeParse(value).data ?? null;
}

function parseJSON(text: string): unknown {
  try {
    const value: unknown = JSON.parse(text);

    return value;
  } catch {
    return null;
  }
}

async function* readEvents(body: ReadableStream<Uint8Array>): AsyncIterable<string> {
  const decoder = new TextDecoder();

  let rest = '';
  let endsInReturn = false;
  let data: string[] = [];

  for await (const chunk of body) {
    const decoded = decoder.decode(chunk, { stream: true });

    // A line break of two characters can be split over two chunks, and its first half ended the line.
    const text = endsInReturn && decoded.startsWith('\n') ? decoded.slice(1) : decoded;

    if (decoded !== '') {
      endsInReturn = decoded.endsWith('\r');
    }

    // Only the new text is searched, so a long line in many small parts stays quick to read.
    const [first = '', ...others] = text.split(/\r\n|\n|\r/u);
    const lines = [rest + first, ...others];

    rest = lines.pop() ?? '';

    for (const line of lines) {
      if (line.startsWith('data:')) {
        data.push(line.slice('data:'.length).replace(/^ /u, ''));
      } else if (line === '' && data.length > 0) {
        yield data.join('\n');
        data = [];
      }
    }
  }
}
