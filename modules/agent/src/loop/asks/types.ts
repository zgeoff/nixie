import type { FailureKind } from '../../types.ts';

// One small question to a model, with no thread and no tools.
export interface Ask {
  // What the user picks a model for, such as small.
  readonly role: string;
  readonly system: string;
  readonly prompt: string;

  // The most the model may write, its reasoning included.
  readonly maxTokens: number;

  // The log's last forget when the caller read the words in the prompt, so an ask on words forgotten
  // since then never leaves. Left out, only a forget after the ask counts.
  readonly lastForgetSeq?: number;

  // Of the work that asks, so the ask ends with it.
  readonly signal: AbortSignal;
}

export type Answered =
  | { readonly kind: 'answered'; readonly text: string }
  | { readonly kind: 'none'; readonly reason: NoAnswer };

// no-model: the role has no model, its model waits for the user, or the rules refuse its place.
// failed: no answer came, or a blank one. cut-short: it reached maxTokens. secret: it held a secret
// that nixie knows. forgotten: something was forgotten while it was out. stopped: its signal ended it.
export type NoAnswer = 'no-model' | 'failed' | 'cut-short' | 'secret' | 'forgotten' | 'stopped';

// What an ask gives the feature that uses it. Never call ask inside a transaction, because the store
// would wait for the model.
export interface Asks {
  readonly ask: (ask: Ask) => Promise<Answered>;
}

// How an ask that left ended. interrupted: nixie stopped before it had an end.
export type AskOutcome = 'answered' | Exclude<NoAnswer, 'no-model'> | 'interrupted';

export interface AskEnd {
  readonly outcome: AskOutcome;

  // Why the request failed, or null when it answered or was cut.
  readonly error: FailureKind | null;
}
