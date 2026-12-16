import type {
  Actor,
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

// The parts of a running host the API reads, and the check of who sends a request. The
// distribution passes the running host's own methods.
export interface APIPorts {
  // The owner the request speaks for, or null when its token is missing or wrong.
  readonly authorize: (request: Request) => Actor | null;
  readonly callAs: (actor: Actor) => CallOperation;
  readonly settle: (actor: Actor, holdID: string, verdict: Verdict) => Promise<Settlement>;
  readonly holds: () => readonly Hold[];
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

export interface RequestContext {
  readonly actor: Actor | null;
}
