import { expect, mock, test } from 'bun:test';
import type { HarnessLink } from '@heynixie/testing';
import { makeProposalHold } from './make-proposal-hold';

test('it holds the ask thread at the proposal fault point with the kind task', async () => {
  const waitAtFaultPoint = mock<HarnessLink['waitAtFaultPoint']>(() => Promise.resolve());
  const hold = makeProposalHold({ waitAtFaultPoint });

  await hold({ thread: 'conversation', shortID: 'ab12' });

  expect(waitAtFaultPoint.mock.calls).toStrictEqual([
    ['proposal.commit.after', { kind: 'task', id: 'conversation' }],
  ]);
});
