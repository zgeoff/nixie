import { expect, test } from 'bun:test';
import type { ApprovalRead } from '../types';
import { collectToastApprovals } from './collect-toast-approvals';

function setupTest() {
  return {
    buildRead: (proposalID: string, sequence: number, state: 'pending' | 'approved') =>
      ({
        proposal: {
          proposalID,
          shortID: proposalID,
          kind: 'action',
          riskClass: 'routine',
          actionHash: 'sha256:action',
          ruleHash: null,
          cause: 'no_rule',
          state,
          createdAt: new Date('2026-11-28T00:00:00Z'),
          lapsesAt: new Date('2026-12-01T00:00:00Z'),
          deadlineAt: null,
          deferGeneration: 0,
          deferUntil: null,
          thread: 'conversation',
          taskID: null,
          sequence,
        },
        body: null,
        task: null,
        chain: [],
        choices: ['approve', 'defer', 'decline'],
        passkeyChoices: [],
        isFreshTap: false,
        answeredOn: null,
        isAnsweredHere: false,
        call: null,
      }) satisfies ApprovalRead,
  };
}

test('it lists open cards newest first', () => {
  const ctx = setupTest();

  const toasts = collectToastApprovals({
    reads: new Map([
      ['a', ctx.buildRead('a', 1, 'pending')],
      ['b', ctx.buildRead('b', 2, 'pending')],
    ]),
    shownIDs: new Set(),
    dismissedIDs: new Set(),
  });

  expect(toasts.map((item) => item.proposal.proposalID)).toStrictEqual(['b', 'a']);
});

test('it leaves out a dismissed card', () => {
  const ctx = setupTest();

  const toasts = collectToastApprovals({
    reads: new Map([
      ['a', ctx.buildRead('a', 1, 'pending')],
      ['b', ctx.buildRead('b', 2, 'pending')],
    ]),
    shownIDs: new Set(),
    dismissedIDs: new Set(['b']),
  });

  expect(toasts.map((item) => item.proposal.proposalID)).toStrictEqual(['a']);
});

test('it keeps an answered card that was open on this page and drops one that never was', () => {
  const ctx = setupTest();

  const toasts = collectToastApprovals({
    reads: new Map([
      ['a', ctx.buildRead('a', 1, 'approved')],
      ['b', ctx.buildRead('b', 2, 'approved')],
    ]),
    shownIDs: new Set(['a']),
    dismissedIDs: new Set(),
  });

  expect(toasts.map((item) => item.proposal.proposalID)).toStrictEqual(['a']);
});

test('it puts open cards before an answered card, even a newer one', () => {
  const ctx = setupTest();

  const toasts = collectToastApprovals({
    reads: new Map([
      ['a', ctx.buildRead('a', 1, 'pending')],
      ['b', ctx.buildRead('b', 2, 'pending')],
      ['c', ctx.buildRead('c', 3, 'approved')],
    ]),
    shownIDs: new Set(['c']),
    dismissedIDs: new Set(),
  });

  expect(toasts.map((item) => item.proposal.proposalID)).toStrictEqual(['b', 'a', 'c']);
});
