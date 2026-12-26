import type { GuestReply, StopReason } from '@heynixie/computer-wire';

type WithoutFront<Reply> = Reply extends { readonly front: unknown } ? Omit<Reply, 'front'> : Reply;

// A reply before the desk adds the window in front to it.
export type TabReply = WithoutFront<GuestReply>;

export interface StopFacts {
  readonly mayHaveActed?: boolean;

  // what the browser called a page that never came
  readonly error?: string | null;
}

export function buildStop(reason: StopReason, facts: StopFacts = {}): TabReply {
  const error = facts.error ?? null;

  return {
    kind: 'stopped',
    reason,
    mayHaveActed: facts.mayHaveActed ?? false,
    ...(error === null ? {} : { error }),
  };
}
