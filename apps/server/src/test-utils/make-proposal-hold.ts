import type { HarnessLink } from '@heynixie/testing';
import type { WrittenAsk } from '@heynixie/tools/run';

// The hold a crash test arms with `proposal.commit.after`: it stops the runner after the
// transaction that wrote a call's ask commits, with the kind `task` and the ask's thread.
export function makeProposalHold(
  link: Pick<HarnessLink, 'waitAtFaultPoint'>,
): (ask: WrittenAsk) => Promise<void> {
  return (ask) => link.waitAtFaultPoint('proposal.commit.after', { kind: 'task', id: ask.thread });
}
