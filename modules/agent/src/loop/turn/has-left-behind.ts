import type { UnreadMessage } from './types.ts';

export interface LeftFacts {
  readonly nowMs: number;

  // The place in the log before which a message that is still unread had no room in a full request.
  readonly leftBeforeSeq: number;
}

// Whether a full request left behind messages that wake nobody, though it took the one that woke the
// thread. The next turn opens for them. One that is due wakes the thread itself, and a brief that wakes
// nobody waits for its task's time.
export function hasLeftBehind(unread: readonly UnreadMessage[], facts: LeftFacts): boolean {
  const readable = unread.filter((message) => message.text !== null);

  const isWoken = readable.some(
    (message) => message.wakesAtMs !== null && message.wakesAtMs <= facts.nowMs,
  );

  const [oldest] = readable;

  return (
    !isWoken &&
    oldest !== undefined &&
    oldest.wakesAtMs === null &&
    !oldest.endsBatch &&
    oldest.seq < facts.leftBeforeSeq
  );
}
