import type {
  Actor,
  CallCard,
  CallResult,
  Clock,
  EventEnvelope,
  EventQuery,
  Hold,
  Settlement,
  Verdict,
} from '@heynixie/core';

// Sends one operation as the actor, through the actor's granted client, so grants, policy and holds apply.
export type CallOperation = (operation: string, input: unknown) => Promise<CallResult<unknown>>;

export type PresentedHold =
  | { readonly kind: 'card'; readonly card: CallCard | null }
  | { readonly kind: 'stopped' };

// The parts of a running host the API reads, and the check of who sends a request. The
// distribution passes the running host's own methods.
export interface APIPorts {
  // The actor every call runs as. A request speaks for the owner once its session token checks as
  // live through devices.check, so an install without the devices feature answers every call
  // UNAUTHORIZED.
  readonly owner: Actor;
  readonly callAs: (actor: Actor) => CallOperation;
  readonly settle: (actor: Actor, holdID: string, verdict: Verdict) => Promise<Settlement>;
  readonly holds: () => readonly Hold[];

  // The card of a held call, from the feature that owns its operation, or null. The distribution
  // composes each feature's presentation function here, and answers stopped when a read it made
  // found nixie stopping, so the API never takes that card for a changed one.
  readonly presentHold: (hold: Hold) => Promise<PresentedHold>;
  readonly history: (query: EventQuery) => readonly EventEnvelope[];
  readonly actors: () => readonly Actor[];
  readonly clock: Clock;

  // The thread whose turns the conversation's interrupt ends.
  readonly threadID: string;

  // How often a live stream looks for messages that arrived with no signal, such as a reminder.
  readonly pollMs?: number;
}

// The model loop's live updates, declared here in the same shape, so neither package imports the other.
export type LoopUpdate =
  | { readonly kind: 'turn-started'; readonly threadID: string; readonly turnID: string }
  | {
      readonly kind: 'text-delta';
      readonly threadID: string;
      readonly turnID: string;
      readonly text: string;
    }
  | {
      readonly kind: 'call';
      readonly threadID: string;
      readonly turnID: string;
      readonly name: string;
    }
  | {
      readonly kind: 'call-ended';
      readonly threadID: string;
      readonly turnID: string;
      readonly name: string;
      readonly outcome:
        | 'done'
        | 'held'
        | 'denied'
        | 'invalid'
        | 'failed'
        | 'stopped'
        | 'unknown'
        | 'interrupted'
        | 'gated';
    }
  | {
      readonly kind: 'turn-ended';
      readonly threadID: string;
      readonly turnID: string;
      readonly outcome: 'finished' | 'interrupted' | 'failed' | 'limit';
    };

export interface APIHandler {
  // Answers one HTTP request. Opens no socket: the caller serves it where it chooses.
  readonly answerRequest: (request: Request) => Promise<Response>;

  // Pass to the model loop as its update subscriber. Best effort: a stream that is not open misses it.
  readonly writeUpdate: (update: LoopUpdate) => void;
}

// A request whose session token checked as live.
export interface Caller {
  readonly actor: Actor;
  readonly sessionID: string;
  readonly tokenSource: 'cookie' | 'bearer';

  // Kept only for this request, so a long stream can check its session again.
  readonly token: string;
}

// How the request's session token checked. Only a refusal signs the request out: while nixie stops,
// or when the check fails, the session stays as it was.
export type SignIn =
  | { readonly kind: 'signed-in'; readonly caller: Caller }
  | { readonly kind: 'signed-out' }
  | { readonly kind: 'stopped' }
  | { readonly kind: 'failed'; readonly reason: string };

export interface SignInErrors {
  readonly UNAUTHORIZED: () => Error;
  readonly STOPPED: () => Error;
}

export interface RequestContext {
  readonly signIn: SignIn;

  // Filled by oRPC's response headers plugin, so a procedure can set or drop the session cookie.
  readonly resHeaders?: Headers;
}
