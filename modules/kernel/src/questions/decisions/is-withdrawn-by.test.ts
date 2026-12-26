import { expect, test } from 'bun:test';
import type { WithdrawalCandidate } from './is-withdrawn-by.ts';
import { isWithdrawnBy } from './is-withdrawn-by.ts';

function setupTest() {
  const candidate: WithdrawalCandidate = {
    actionID: 'action-1',
    questionID: 'question-1',
    reason: 'ruling',
    cause: [
      { type: 'tasks.run', id: 'run-7' },
      { type: 'tasks.task', id: 'job-2' },
    ],
    uses: [{ type: 'garden.bed', id: 'bed-3' }],
    isActionForgotten: false,
    raisedEventErased: false,
    isSendOver: false,
  };

  return { candidate };
}

test.each([
  {
    name: 'a stop of a subject in the cause',
    by: { kind: 'stop', cause: { type: 'tasks.run', id: 'run-7' } },
    overrides: {},
    expected: true,
  },
  {
    name: 'a stop of another run',
    by: { kind: 'stop', cause: { type: 'tasks.run', id: 'run-8' } },
    overrides: {},
    expected: false,
  },
  {
    name: 'a stop of the same ID under another type',
    by: { kind: 'stop', cause: { type: 'tasks.task', id: 'run-7' } },
    overrides: {},
    expected: false,
  },
  {
    name: 'a stop when the action was forgotten',
    by: { kind: 'stop', cause: { type: 'tasks.run', id: 'run-8' } },
    overrides: { isActionForgotten: true },
    expected: false,
  },
  {
    name: 'a forget of a subject in the cause',
    by: { kind: 'forget', subject: { type: 'tasks.task', id: 'job-2' } },
    overrides: {},
    expected: true,
  },
  {
    name: 'a forget of what the action uses',
    by: { kind: 'forget', subject: { type: 'garden.bed', id: 'bed-3' } },
    overrides: {},
    expected: true,
  },
  {
    name: 'a forget of the action',
    by: { kind: 'forget', subject: { type: 'kernel.action', id: 'action-1' } },
    overrides: {},
    expected: true,
  },
  {
    name: 'a forget of the question',
    by: { kind: 'forget', subject: { type: 'kernel.question', id: 'question-1' } },
    overrides: {},
    expected: true,
  },
  {
    name: 'a forget that took the result of the action',
    by: { kind: 'forget', subject: { type: 'notebook.page', id: 'p-1' } },
    overrides: { isActionForgotten: true },
    expected: true,
  },
  {
    name: 'a forget that erased the raised event',
    by: { kind: 'forget', subject: { type: 'notebook.page', id: 'p-1' } },
    overrides: { raisedEventErased: true },
    expected: true,
  },
  {
    name: 'a stop of the cause of a question about an unknown send',
    by: { kind: 'stop', cause: { type: 'tasks.run', id: 'run-7' } },
    overrides: { reason: 'unknown-send' },
    expected: false,
  },
  {
    name: 'a forget of the action behind a question about an unknown send',
    by: { kind: 'forget', subject: { type: 'kernel.action', id: 'action-1' } },
    overrides: { reason: 'unknown-send' },
    expected: true,
  },
  {
    name: 'a forget of the cause of a question about an unknown send',
    by: { kind: 'forget', subject: { type: 'tasks.run', id: 'run-7' } },
    overrides: { reason: 'unknown-send' },
    expected: false,
  },
  {
    name: 'a forget that erased the input of a question about an unknown send',
    by: { kind: 'forget', subject: { type: 'tasks.run', id: 'run-7' } },
    overrides: { reason: 'unknown-send', isActionForgotten: true },
    expected: false,
  },
  {
    name: 'a forget that erased the event that raised a question about an unknown send',
    by: { kind: 'forget', subject: { type: 'notebook.page', id: 'p-1' } },
    overrides: { reason: 'unknown-send', raisedEventErased: true },
    expected: true,
  },
  {
    name: 'a forget that ended the send that a question asks about',
    by: { kind: 'forget', subject: { type: 'notebook.page', id: 'p-1' } },
    overrides: { reason: 'unknown-send', isSendOver: true },
    expected: true,
  },
  {
    name: 'a forget of something unrelated',
    by: { kind: 'forget', subject: { type: 'notebook.page', id: 'p-1' } },
    overrides: {},
    expected: false,
  },
] as const)('#isWithdrawnBy answers $expected for $name', (row) => {
  const ctx = setupTest();

  expect(isWithdrawnBy(row.by, { ...ctx.candidate, ...row.overrides })).toBe(row.expected);
});
