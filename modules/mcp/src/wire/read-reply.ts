import { isRecord } from '@zgeoff/std';
import { z } from 'zod';

const replySchema = z.object({
  jsonrpc: z.literal('2.0'),
  id: z.number(),
  result: z.record(z.string(), z.json()).optional(),
  error: z.object({ code: z.number(), message: z.string() }).optional(),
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

function parseReply(text: string, id: number): Reply | null {
  let value: unknown;

  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }

  if (!isRecord(value) || value['id'] !== id) {
    return null;
  }

  return replySchema.safeParse(value).data ?? null;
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

    const lines = (rest + text).split(/\r\n|\n|\r/u);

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
