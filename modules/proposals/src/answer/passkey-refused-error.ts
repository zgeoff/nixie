import type { AnswerRefusal } from './types';

export class PasskeyRefusedError extends Error {
  override readonly name = 'PasskeyRefusedError';

  readonly refusal: AnswerRefusal;

  constructor(refusal: AnswerRefusal) {
    super(`the passkey check refuses the answer: ${refusal.error}`);

    this.refusal = refusal;
  }
}
