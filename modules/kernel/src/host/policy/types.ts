import type { JsonValue, SubjectRef } from '../../core-tier/types.ts';
import type {
  Actor,
  Effect,
  JudgedImpact,
  Listing,
  Presence,
  QuestionID,
  SendID,
  WiredReadPort,
  WorkScope,
} from '../../types.ts';

// Policy and rulings.
export type Check =
  | { readonly kind: 'new' }
  | {
      readonly kind: 'answer';
      readonly questionID: QuestionID;
      readonly answeredBy: Actor;
      readonly presence: Presence | null;

      // The cause of the work that answered, such as your page, and not of the action it answers.
      readonly cause: readonly SubjectRef[];
      readonly atMs: number;

      // The log's newest event when the answer was given. What changed since has a greater seq, whatever
      // the clock did.
      readonly answeredSeq: number;

      // The answer was held while its work waited, and now runs as it was given. Left out for one
      // given now.
      readonly wasHeld?: true;
    }
  | {
      readonly kind: 'attempt';
      readonly sendID: SendID;
      readonly attempt: number;

      // The log's place of the approval that lets the send go, or null when nobody approved it. It is 0
      // when the approval's record can't be read, so everything counts as changed since.
      readonly answeredSeq: number | null;
    }

  // Work with no action, such as a poll, before it goes to a place. Its ask raises no question.
  | { readonly kind: 'reach'; readonly work: string };

// A check of an action, which its record keeps.
export type ActionCheck = Exclude<Check, { readonly kind: 'reach' }>;

export interface PolicyInput {
  readonly work?: WorkScope;
  readonly check: Check;
  readonly actor: Actor;
  readonly operation: string;
  readonly input: unknown;
  readonly inputDigest: string;

  // The input fields the operation marks as content, or null when it marks none.
  readonly contentArgs: readonly string[] | null;
  readonly impact: JudgedImpact;
  readonly effects: readonly Effect[];
  readonly cause: readonly SubjectRef[];
  readonly presence: Presence | null;
  readonly atMs: number;

  // For an answer that lets a held action run: that action, whose impact this input carries.
  readonly answers?: AnsweredAction;
}

// What the policy judged of an action, whoever then answered for it.
export type PolicyFacts = Omit<PolicyInput, 'check' | 'presence'>;

export interface AnsweredAction {
  readonly operation: string;

  // What the action does, out of what its operation declares.
  readonly effects: readonly Effect[];
}

export interface RulingReason {
  readonly text: string;
  readonly credits: readonly { readonly item: SubjectRef; readonly version: number }[];
  readonly detail?: JsonValue;
}

export type Ruling =
  | { readonly kind: 'allow'; readonly reason: RulingReason }

  // canRetry: better evidence may let the same request through, so it uses up no key.
  | { readonly kind: 'deny'; readonly reason: RulingReason; readonly canRetry?: true }
  | { readonly kind: 'ask'; readonly reason: RulingReason; readonly expiresAtMs?: number };

export interface Installed {
  readonly operations: readonly InstalledListing[];

  // Every type a cause may name, the kernel's own included.
  readonly subjectTypes: ReadonlySet<string>;

  // The names of the workers, runners and services that go outside, such as mail.poll.
  readonly works: ReadonlySet<string>;
}

interface InstalledListing extends Listing {
  // The feature that brought it while nixie runs; left out for one there from the start.
  readonly broughtBy?: string;
}

export type Policy = WiredReadPort<[input: PolicyInput], Ruling>;
