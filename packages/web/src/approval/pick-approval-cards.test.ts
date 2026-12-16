import { expect, test } from 'bun:test';
import { pickApprovalCards } from './pick-approval-cards.ts';

test('it shows every listed hold as waiting when the page answered none', () => {
  const hold = {
    holdID: 'hold-1',
    operation: 'notebook.write',
    reason: 'waits',
    actor: 'assistant',
    atMs: 1,
    card: null,
    cardHash: 'card-hash-1',
    context: { taskID: null, taskName: null, jobID: null },
  } as const;

  expect(pickApprovalCards([hold], [])).toStrictEqual([{ hold, outcome: null }]);
});

test('it keeps the card of a hold this page answered after it leaves the list', () => {
  const hold = {
    holdID: 'hold-1',
    operation: 'notebook.write',
    reason: 'waits',
    actor: 'assistant',
    atMs: 1,
    card: null,
    cardHash: 'card-hash-1',
    context: { taskID: null, taskName: null, jobID: null },
  } as const;

  expect(
    pickApprovalCards([], [{ hold, result: { kind: 'answered', answer: { state: 'done' } } }]),
  ).toStrictEqual([{ hold, outcome: { kind: 'answered', answer: { state: 'done' } } }]);
});

test('it keeps the card of a hold answered elsewhere with what nixie said', () => {
  const hold = {
    holdID: 'hold-1',
    operation: 'notebook.write',
    reason: 'waits',
    actor: 'assistant',
    atMs: 1,
    card: null,
    cardHash: 'card-hash-1',
    context: { taskID: null, taskName: null, jobID: null },
  } as const;

  expect(
    pickApprovalCards(
      [],
      [{ hold, result: { kind: 'closed', text: 'It was already answered: rejected.' } }],
    ),
  ).toStrictEqual([
    { hold, outcome: { kind: 'closed', text: 'It was already answered: rejected.' } },
  ]);
});

test('it leaves a hold answerable while it still waits after a failed answer', () => {
  const hold = {
    holdID: 'hold-1',
    operation: 'notebook.write',
    reason: 'waits',
    actor: 'assistant',
    atMs: 1,
    card: null,
    cardHash: 'card-hash-1',
    context: { taskID: null, taskName: null, jobID: null },
  } as const;

  expect(pickApprovalCards([hold], [{ hold, result: { kind: 'failed' } }])).toStrictEqual([
    { hold, outcome: null },
  ]);
});

test('it marks the outcome unknown when a hold leaves the list after a failed answer', () => {
  const hold = {
    holdID: 'hold-1',
    operation: 'notebook.write',
    reason: 'waits',
    actor: 'assistant',
    atMs: 1,
    card: null,
    cardHash: 'card-hash-1',
    context: { taskID: null, taskName: null, jobID: null },
  } as const;

  expect(pickApprovalCards([], [{ hold, result: { kind: 'failed' } }])).toStrictEqual([
    { hold, outcome: { kind: 'unknown' } },
  ]);
});

test('it takes the latest answer when the owner retried a failed one', () => {
  const hold = {
    holdID: 'hold-1',
    operation: 'notebook.write',
    reason: 'waits',
    actor: 'assistant',
    atMs: 1,
    card: null,
    cardHash: 'card-hash-1',
    context: { taskID: null, taskName: null, jobID: null },
  } as const;

  expect(
    pickApprovalCards(
      [],
      [
        { hold, result: { kind: 'failed' } },
        { hold, result: { kind: 'answered', answer: { state: 'rejected' } } },
      ],
    ),
  ).toStrictEqual([{ hold, outcome: { kind: 'answered', answer: { state: 'rejected' } } }]);
});
