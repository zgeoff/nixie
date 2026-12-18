import type { JsonValue, SubjectRef } from '../core-tier/types.ts';
import type {
  ActionID,
  Actor,
  Description,
  Effect,
  Impact,
  Presence,
  QuestionID,
  SendID,
  WiredReadPort,
} from '../types.ts';

// ---------------------------------------------------------------------------------------------
// Policy and rulings.
export type Check =
  | { readonly kind: 'new' }
  | {
      readonly kind: 'answer';
      readonly questionID: QuestionID;
      readonly answeredBy: Actor;
      readonly presence: Presence | null;
      readonly atMs: number;
    }
  | {
      readonly kind: 'attempt';
      readonly sendID: SendID;
      readonly attempt: number;
      readonly answeredAtMs: number | null;
    };

export interface PolicyInput {
  readonly check: Check;
  readonly actor: Actor;
  readonly operation: string;
  readonly input: unknown;
  readonly inputDigest: string;

  // The input fields the operation marks as content, or null when it marks none.
  readonly contentArgs: readonly string[] | null;
  readonly impact: Impact;
  readonly effects: readonly Effect[];
  readonly cause: readonly SubjectRef[];
  readonly presence: Presence | null;
  readonly atMs: number;
}

export interface RulingReason {
  readonly text: string;
  readonly credits: readonly { readonly item: SubjectRef; readonly version: number }[];
  readonly detail?: JsonValue;
}

export type Ruling =
  | { readonly kind: 'allow'; readonly reason: RulingReason }
  | { readonly kind: 'deny'; readonly reason: RulingReason }
  | { readonly kind: 'ask'; readonly reason: RulingReason; readonly expiresAtMs?: number };

export type Policy = WiredReadPort<[input: PolicyInput], Ruling>;

// ---------------------------------------------------------------------------------------------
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
  | { readonly kind: 'unknown-send'; readonly sendID: SendID; readonly attempts: number };

export type WithdrawnBy =
  | { readonly kind: 'stop'; readonly cause: SubjectRef }
  | { readonly kind: 'forget'; readonly subject: SubjectRef }

  // Whoever asked took it back.
  | { readonly kind: 'asker' }

  // The subject, which the action uses, changed.
  | { readonly kind: 'changed'; readonly subject: SubjectRef };

export type QuestionState<Choice extends string> =
  | { readonly kind: 'open' }
  | {
      readonly kind: 'answered';
      readonly byActorID: string;
      readonly choice: Choice;
      readonly atMs: number;
      readonly presence: Presence | null;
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
  readonly expiry: { readonly atMs: number; readonly source: 'operation' | 'policy' } | null;

  // When the user asked to see it again, or null. It can be answered before then.
  readonly laterUntilMs: number | null;
  readonly state: QuestionState<Choice>;
}

export interface Edit {
  readonly path: readonly (string | number)[];
  readonly value: JsonValue;
}

export interface Answer<Choice extends string = string> {
  readonly questionID: QuestionID;
  readonly choice: Choice;
  readonly seenDescriptionVersion: string | null;
  readonly edits?: readonly Edit[];

  // What the user wrote beside a reject or a later, which the asker reads.
  readonly note?: string;

  // When to ask again. Only a later takes it, and it must have one.
  readonly laterUntilMs?: number;
}
