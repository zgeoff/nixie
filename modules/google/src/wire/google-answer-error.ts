import { SendRefusedError } from '@heynixie/kernel';
import type { GoogleReply } from './call-google.ts';

type BadAnswer = Exclude<GoogleReply, { kind: 'ok' | 'rate-limited' }>;

// An answer of Google's that a caller may plan for, such as one for an item that is gone.
export class GoogleAnswerError extends Error {
  readonly answer: BadAnswer;

  constructor(answer: BadAnswer) {
    super(`Google answered ${answer.kind}${'status' in answer ? ` ${String(answer.status)}` : ''}`);

    this.name = 'GoogleAnswerError';
    this.answer = answer;
  }

  get isMissing(): boolean {
    return (
      this.answer.kind === 'refused' && (this.answer.status === 404 || this.answer.status === 410)
    );
  }
}

// The longest wait that Google may ask for with whoever asked still waiting.
const LONGEST_WAIT_MS = 30_000;

// The answer of a request that went well. Any other throws, and one about a limit throws the refusal
// that carries how long Google asks to wait.
export function getOkReply(reply: GoogleReply): Extract<GoogleReply, { kind: 'ok' }> {
  if (reply.kind === 'ok') {
    return reply;
  }

  if (reply.kind !== 'rate-limited') {
    throw new GoogleAnswerError(reply);
  }

  const waitMs = reply.retryAfterMs;

  const words =
    waitMs === null
      ? 'Google takes no more requests from this account for now.'
      : `Google asks to wait ${String(Math.ceil(waitMs / 1000))} seconds before the next request.`;

  throw new SendRefusedError(words, {
    canClear: waitMs === null || waitMs <= LONGEST_WAIT_MS,
    ...(waitMs === null ? {} : { retryAfterMs: waitMs }),
  });
}
