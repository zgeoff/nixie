import type { DescriptionField } from '../types.ts';

export interface NeedsUserAsk {
  // nothing: nothing has changed so far. unknown: the service may have changed something before it
  // asked, so the send counts as one that may have gone. The attempt after the answer goes under any
  // retry rule, so it must go on with the same work and never start it anew.
  readonly changed: 'nothing' | 'unknown';

  // The lines the card shows under the sentence. The user fills in each line with an edit, and the
  // next attempt reads what they gave as context.given, under the edit's path.
  readonly fields?: readonly DescriptionField[];
}

// Thrown by an attempt that needs the user first, such as a fresh tap or a code a shop sent them. The
// kernel asks the user with the sentence and the fields. An answer starts the next attempt, and a
// rejection calls the action off.
export class NeedsUserError extends Error {
  readonly fields: readonly DescriptionField[];

  readonly changed: 'nothing' | 'unknown';

  constructor(sentence: string, ask: NeedsUserAsk) {
    super(sentence);

    this.name = 'NeedsUserError';
    this.fields = ask.fields ?? [];
    this.changed = ask.changed;
  }
}
