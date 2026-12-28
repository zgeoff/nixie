import type { WiredRead } from '@heynixie/kernel';

// What the distribution asks of whatever gives each agent in a thread a runner inbox of its own.
export interface Inboxes {
  readonly isInboxID: (threadID: string) => boolean;

  // null for an inbox that is unknown.
  readonly readInbox: (
    wired: WiredRead,
    inboxID: string,
  ) => Promise<{ readonly agentID: string; readonly isBlind: boolean } | null>;
}
