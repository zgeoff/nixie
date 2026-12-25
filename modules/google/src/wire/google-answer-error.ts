import type { RefusedReply } from './make-ask-google.ts';

// A refusal of Google's that a caller may plan for, such as one for an item that is gone.
export class GoogleAnswerError extends Error {
  readonly reply: RefusedReply;

  constructor(reply: RefusedReply) {
    super(`Google answered ${String(reply.status)}`);

    this.name = 'GoogleAnswerError';
    this.reply = reply;
  }

  get isMissing(): boolean {
    return this.reply.status === 404 || this.reply.status === 410;
  }
}
