import type { GuestPage, GuestReply, StopReason } from '@heynixie/computer-wire';

type WithoutFront<Reply> = Reply extends { readonly front: unknown } ? Omit<Reply, 'front'> : Reply;

// A reply before the desk adds the window in front to it.
export type TabReply = WithoutFront<GuestReply>;

export interface StopFacts {
  readonly mayHaveActed?: boolean;
  readonly page?: GuestPage | null;
}

export function buildStop(reason: StopReason, facts: StopFacts = {}): TabReply {
  return {
    kind: 'stopped',
    reason,
    mayHaveActed: facts.mayHaveActed ?? false,
    page: facts.page ?? null,
  };
}
