import type { DeliveredState } from '@heynixie/threads';

// heard: whoever was asked has read the question. gone: every message with it was forgotten, so nobody
// ever will. unread: it still waits to be read.
export type AskHearing = 'heard' | 'gone' | 'unread';

// How far a question got, from what became of each message with it.
export function pickAskHearing(states: readonly (DeliveredState | undefined)[]): AskHearing {
  if (states.includes('present')) {
    return 'heard';
  }

  return states.every((state) => state === 'forgotten') ? 'gone' : 'unread';
}
