import { SendRefusedError } from '@heynixie/kernel';
import { failures } from '../failures.ts';
import type { GeminiLine } from '../types.ts';
import { isKeyRefused } from './is-key-refused.ts';

export interface GeminiRequest {
  readonly method: 'GET' | 'POST';
  readonly url: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: string | Uint8Array<ArrayBuffer>;

  // Whether Gemini bills for it, so one that broke off after it left may have cost money.
  readonly isBilled: boolean;
}

export interface GeminiReply {
  readonly headers: Headers;
  readonly text: string;
}

// Sends one request with the key, and gives its reply once Gemini took it. Any other end throws in
// words of nixie's own, except a request cut off by its signal, whose reason only the caller knows.
export async function sendRequest(line: GeminiLine, request: GeminiRequest): Promise<GeminiReply> {
  const reply = await readReply(line, request);

  if (isKeyRefused(reply.status, reply.text)) {
    throw failures.keyRefused();
  }

  if (reply.status !== 200) {
    throw failures.notTaken();
  }

  return reply;
}

async function readReply(line: GeminiLine, request: GeminiRequest) {
  // Set once Gemini began to answer, because removing the key then cuts off an answer that it bills.
  const progress = { hasReply: false };

  try {
    const response = await line.fetch(request.url, {
      method: request.method,
      secret: line.secret,
      signal: line.signal,
      ...(request.headers === undefined ? {} : { headers: request.headers }),
      ...(request.body === undefined ? {} : { body: request.body }),
    });

    progress.hasReply = true;

    return { status: response.status, headers: response.headers, text: await response.text() };
  } catch (error) {
    if (line.signal.aborted) {
      throw error;
    }

    // Before a reply, a refusal means that nothing left nixie. Anything else broke off on the way.
    throw request.isBilled && (progress.hasReply || !(error instanceof SendRefusedError))
      ? failures.brokeOff()
      : failures.notTaken();
  }
}
