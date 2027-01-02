import { PlaceRefusedError, SendRefusedError } from '@heynixie/kernel';
import { failures } from '../failures.ts';
import type { GeminiLine } from '../types.ts';
import { describeErrorReply } from './describe-error-reply.ts';
import { isKeyRefused } from './is-key-refused.ts';

export interface GeminiRequest {
  readonly method: 'GET' | 'POST';
  readonly url: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: string | Uint8Array<ArrayBuffer>;

  // Whether Gemini bills for it, so one that broke off after it left may have cost money.
  readonly isBilled: boolean;
  readonly mayLeaveFile?: boolean;
}

export interface GeminiReply {
  readonly headers: Headers;
  readonly text: string;
}

// Sends one request with the key, and gives its reply once Gemini took it. Any other end throws the
// sentence for the assistant, except a request cut off by its signal, whose reason only the caller
// knows.
export async function sendRequest(line: GeminiLine, request: GeminiRequest): Promise<GeminiReply> {
  const reply = await readReply(line, request);

  if (reply.status !== 200) {
    const reason = describeErrorReply(reply.status, reply.text);

    if (isKeyRefused(reply.status, reply.text)) {
      // A 403 can concern only this model. Keep the other uses available.
      if (reply.status !== 403) {
        await line.noteKeyRefused?.();
      }

      throw failures.keyRefused(reason);
    }

    throw failures.answeredError(reason);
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
    // A lost receipt leaves no name to delete by. Never guess which upload to remove.
    if (
      request.mayLeaveFile === true &&
      !(error instanceof PlaceRefusedError) &&
      !(error instanceof SendRefusedError && error.changed === 'nothing')
    ) {
      line.noteRemovalFailed();
    }

    if (line.signal.aborted) {
      throw error;
    }

    // A network that opened no connection sent nothing, whatever an earlier request did.
    if (error instanceof PlaceRefusedError) {
      throw failures.notReached(error.canClear);
    }

    // With the key gone no other try can work, and Gemini bills nothing for an upload.
    if (!request.isBilled) {
      throw error instanceof SendRefusedError
        ? new SendRefusedError(error.message, { changed: 'nothing' })
        : failures.notReached(true);
    }

    // A key that is gone stops a request before it leaves, and also cuts off one that left. Only the
    // kernel knows which, and only by the network's own error, so that one goes on as it is.
    throw error instanceof SendRefusedError && !progress.hasReply ? error : failures.brokeOff();
  }
}
