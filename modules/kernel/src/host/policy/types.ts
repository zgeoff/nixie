import type { JsonValue, SubjectRef } from '../../core-tier/types.ts';
import type {
  Actor,
  Effect,
  Impact,
  Presence,
  QuestionID,
  SendID,
  WiredReadPort,
} from '../../types.ts';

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
