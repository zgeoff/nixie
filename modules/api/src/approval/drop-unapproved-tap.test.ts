import { expect, test } from 'bun:test';
import type { FreshTapCheck } from '@heynixie/proposals';
import type { AnswerGate } from '../passkey/create-passkey-answer-gate';
import { dropUnapprovedTap } from './drop-unapproved-tap';
import type { ApprovalRun } from './run-approval-answer';

function setupTest() {
  const dropped: string[] = [];

  const check: FreshTapCheck = {
    probeRow: () => Promise.resolve(null),
    probeAction: () => Promise.resolve(null),
    open: () => Promise.resolve(null),
    isHeld: () => true,
    drop: (actionID) => dropped.push(actionID),
  };

  const gate: AnswerGate = {
    kind: 'device',
    check: () => Promise.resolve(null),
    readOpened: () => ({ check, actionID: 'action-1' }),
  };

  return { dropped, gate };
}

test('it keeps the tap of an answer that approved the row', () => {
  const ctx = setupTest();

  dropUnapprovedTap(ctx.gate, {
    status: 'settled',
    settlement: { status: 'answered', result: { proposalID: 'proposal-1', state: 'approved' } },
  });

  expect(ctx.dropped).toStrictEqual([]);
});

test.each([
  {
    title: 'declined',
    run: {
      status: 'settled',
      settlement: { status: 'answered', result: { proposalID: 'proposal-1', state: 'declined' } },
    },
  },
  {
    title: 'deferred',
    run: {
      status: 'settled',
      settlement: { status: 'answered', result: { proposalID: 'proposal-1', state: 'deferred' } },
    },
  },
  {
    title: 'refused by a check',
    run: {
      status: 'settled',
      settlement: { status: 'refused', refusal: { error: 'NOT_FOUND' } },
    },
  },
  {
    title: 'refused by the passkey',
    run: { status: 'passkey_refused', refusal: { error: 'NO_PRF' } },
  },
  { title: 'cut short by a throw', run: null },
] satisfies { title: string; run: ApprovalRun | null }[])(
  'it drops the tap of an answer that $title',
  (row) => {
    const ctx = setupTest();

    dropUnapprovedTap(ctx.gate, row.run);

    expect(ctx.dropped).toStrictEqual(['action-1']);
  },
);
