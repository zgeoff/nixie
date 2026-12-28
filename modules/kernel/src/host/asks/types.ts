import type { JsonValue, SubjectRef } from '../../core-tier/types.ts';
import type {
  ActionID,
  Actor,
  Description,
  Presence,
  ProbeResult,
  QuestionID,
  SendID,
  UnknownReason,
  WiredReadPort,
} from '../../types.ts';
import type { PolicyFacts, RulingReason } from '../types.ts';

// Questions and answers.

export type AskChoice = 'approve' | 'reject' | 'later';

export type UnknownSendChoice = 'retry' | 'happened' | 'drop';

export interface ChoiceSpec<Choice extends string> {
  readonly choice: Choice;
  readonly label: string;
  readonly takesEdits?: boolean;
}

export type QuestionReason =
  | { readonly kind: 'ruling'; readonly reason: RulingReason; readonly sendID: SendID | null }
  | {
      readonly kind: 'unknown-send';
      readonly sendID: SendID;
      readonly attempts: number;

      // Why nixie can't tell, and each probe with what it found, oldest first.
      readonly why: UnknownReason;
      readonly probes: readonly ProbeCheck[];
    };

export interface ProbeCheck {
  readonly found: ProbeResult<unknown>['kind'];
  readonly atMs: number;
}

export type WithdrawnBy =
  | { readonly kind: 'stop'; readonly cause: SubjectRef }
  | { readonly kind: 'forget'; readonly subject: SubjectRef }

  // Whoever asked took it back.
  | { readonly kind: 'asker' }

  // The subject, which the action uses, changed, or a newer action that uses it asked.
  | { readonly kind: 'changed'; readonly subject: SubjectRef };

export type QuestionState<Choice extends string> =
  | { readonly kind: 'open' }
  | {
      readonly kind: 'answered';
      readonly byActorID: string;
      readonly choice: Choice;
      readonly atMs: number;
      readonly presence: Presence | null;

      // What the work that answered was done in, such as the session of a browser, or null.
      readonly answeredFrom: SubjectRef | null;
    }
  | { readonly kind: 'withdrawn'; readonly by: WithdrawnBy; readonly atMs: number }
  | { readonly kind: 'expired'; readonly source: 'operation' | 'policy'; readonly atMs: number };

export interface Question<Choice extends string = string> {
  readonly id: QuestionID;
  readonly shortID: string;
  readonly actionID: ActionID;
  readonly operation: string;
  readonly actorID: string;
  readonly cause: readonly SubjectRef[];
  readonly reason: QuestionReason;
  readonly choices: readonly ChoiceSpec<Choice>[];
  readonly description:
    | { readonly kind: 'drawn'; readonly value: Description; readonly version: string }
    | { readonly kind: 'failed' };
  readonly raisedAtMs: number;

  // When its time to answer last began: as it was raised, as it came back from being put off, or as
  // nixie dropped an answer it held.
  readonly askedAtMs: number;
  readonly expiry: { readonly atMs: number; readonly source: 'operation' | 'policy' } | null;

  // When the user put it off until, or null. It can be answered before then.
  readonly laterUntilMs: number | null;
  readonly state: QuestionState<Choice>;
}

export type ReadFileFacts = WiredReadPort<[file: SubjectRef], FileFacts | null>;

export interface FileFacts {
  readonly name: string;
  readonly type: string;
}

// What an open question asks about, for a reader that draws no card, such as the one that tells the
// user a card waits.
export interface WaitingQuestion {
  readonly questionID: QuestionID;
  readonly shortID: string;
  readonly actionID: ActionID;
  readonly operation: string;
  readonly actorID: string;
  readonly cause: readonly SubjectRef[];
  readonly why: 'ruling' | 'send' | 'unknown-send';

  // The ruling's own, such as the tap an answer takes, or null for a question that a send raised. It
  // can hold words of the card, so a reader takes what it needs and stores none of it.
  readonly detail: RulingReason['detail'] | null;
  readonly raisedAtMs: number;
  readonly seenAtMs: number | null;

  // No event says that a question put off is back, so look again then.
  readonly laterUntilMs: number | null;
  readonly expiresAtMs: number | null;
}

export interface Edit {
  readonly path: readonly (string | number)[];
  readonly value: JsonValue;
}

// One line of a card that the user changed as they approved it.
export interface UserEdit {
  // In the operation's input.
  readonly path: readonly (string | number)[];

  // The card's line.
  readonly label: string;

  // The new value.
  readonly value: JsonValue;
}

// An approval or a rejection of a card that the rules raised, in the commit that takes it.
export interface AnsweredAsk {
  readonly questionID: QuestionID;
  readonly actionID: ActionID;
  readonly choice: 'approve' | 'reject';
  readonly answeredBy: Actor;

  // When the user answered, which for a held answer is before it took effect.
  readonly atMs: number;

  // Why the rules asked.
  readonly reason: RulingReason;

  // What the rules judged, or null for an approval that the user edited.
  readonly asked: PolicyFacts | null;
}

export interface Answer<Choice extends string = string> {
  readonly questionID: QuestionID;
  readonly choice: Choice;
  readonly seenDescriptionVersion: string | null;
  readonly edits?: readonly Edit[];

  // What the user wrote beside a reject or a later, which the asker reads word for word.
  readonly note?: string;

  // When to ask again. Only a later takes it, and a later must have one.
  readonly laterUntilMs?: number;
}
