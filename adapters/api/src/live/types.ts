import type { Clock } from '@heynixie/core';

// What the hub carries: the loop's preview, a forget, and topics that changed. Messages are not
// carried: a stream reads them from the conversation.
export type LiveEvent =
  | { readonly kind: 'turn-started'; readonly turnID: string }
  | {
      readonly kind: 'turn-ended';
      readonly turnID: string;
      readonly outcome: 'finished' | 'interrupted' | 'failed' | 'limit';
    }
  | { readonly kind: 'delta'; readonly turnID: string; readonly text: string }
  | { readonly kind: 'call'; readonly turnID: string; readonly name: string }
  | {
      readonly kind: 'call-ended';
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
  | { readonly kind: 'forgotten'; readonly messageID: string }
  | { readonly kind: 'changed'; readonly topics: readonly ('approvals' | 'activity')[] };

export interface LiveSubscription {
  readonly take: () => LiveEvent[];

  // Resolves when an event waits, after durationMs, or on abort.
  readonly wait: (signal: AbortSignal, durationMs: number, clock: Clock) => Promise<void>;
  readonly leave: () => void;

  // Whether the stream's session was revoked or signed out through this API.
  readonly isEnded: () => boolean;
}
