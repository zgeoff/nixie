import type { ThreadMessage } from '@heynixie/agent';

export type MessageWords = Pick<ThreadMessage, 'text' | 'messageType' | 'shownItems'>;

// A file a message holds, as the agent's words show it: its short ID, and what it is unless nixie
// can no longer read it.
export type MessageFile =
  | { readonly file: string; readonly isDamaged: true }
  | {
      readonly file: string;
      readonly name: string;
      readonly mediaType: string;
      readonly bytes: number;
    };
