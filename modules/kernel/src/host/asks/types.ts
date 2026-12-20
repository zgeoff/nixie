import type { JsonValue, SubjectRef } from '../../core-tier/types.ts';
import type { ActionID, Description, Presence, QuestionID, SendID } from '../../types.ts';
import type { RulingReason } from '../types.ts';

// Questions and answers.

export type AskChoice = 'approve' | 'reject' | 'later';

export type UnknownSendChoice = 'retry' | 'happened' | 'drop';

export type RefusedSendChoice = 'retry' | 'drop';

export interface ChoiceSpec<Choice extends string> {
  readonly choice: Choice;
  readonly label: string;
  readonly takesEdits?: boolean;
}

export type QuestionReason =
  | { readonly kind: 'ruling'; readonly reason: RulingReason; readonly sendID: SendID | null }
  | { readonly kind: 'unknown-send'; readonly sendID: SendID; readonly attempts: number }

  // The service turned down every attempt that reached it, so nothing went out.
  | {
      readonly kind: 'refused-send';
      readonly sendID: SendID;

      // the attempts the service turned down; an attempt that asked the user never counts
      readonly refusals: number;

      // the service's reason for its last refusal
      readonly refusal: string;
    };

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

  // When the user put it off until, or null. It can be answered before then.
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

  // What the user wrote beside a reject or a later, which the asker reads word for word.
  readonly note?: string;

  // When to ask again. Only a later takes it, and a later must have one.
  readonly laterUntilMs?: number;
}
