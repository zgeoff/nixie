import { NeedsUserError } from '@heynixie/kernel';
import type { CallAsk } from '../types.ts';

type AskOptions = ConstructorParameters<typeof NeedsUserError>[1] & { readonly ask: CallAsk };

// Thrown by an attempt that asks the user something, with what the next attempt has to know of it.
export class CallAskError extends NeedsUserError {
  readonly ask: CallAsk;

  constructor(sentence: string, asked: AskOptions) {
    super(sentence, asked);

    this.name = 'CallAskError';
    this.ask = asked.ask;
  }
}
