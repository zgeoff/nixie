import { expect, test } from 'bun:test';
import { isNewAndDone } from './is-new-and-done.ts';

test.each([
  {
    title: 'an act that is done',
    result: { kind: 'done', actionID: 'a-1', value: {} },
    isNew: true,
  },
  {
    title: 'an act whose send is on its way',
    result: { kind: 'sending', actionID: 'a-1', sendID: 's-1' },
    isNew: true,
  },
  {
    title: 'an act that failed',
    result: { kind: 'failed', actionID: 'a-1', reason: 'the bed is frozen' },
    isNew: false,
  },
  {
    title: 'an act that the operation refused',
    result: { kind: 'refused', actionID: 'a-1', refusal: {} },
    isNew: false,
  },
] as const)('it answers $isNew for $title', (row) => {
  const act = { operation: 'garden.sow', foundBefore: null, result: row.result };

  expect(isNewAndDone(act)).toBe(row.isNew);
});

test('it answers false for an act that an earlier try had done', () => {
  const done = { kind: 'done', actionID: 'a-1', value: {} } as const;

  expect(isNewAndDone({ operation: 'garden.sow', foundBefore: done, result: done })).toBeFalse();
});

test.each([
  {
    title: 'approved an action that is done',
    value: { kind: 'answered', result: { kind: 'done', actionID: 'a-2', value: {} } },
    isNew: true,
  },
  {
    title: 'approved an action that then failed',
    value: { kind: 'answered', result: { kind: 'failed', actionID: 'a-2', reason: 'frozen' } },
    isNew: false,
  },
  { title: 'came for a card that had changed', value: { kind: 'stale' }, isNew: false },
  { title: 'is held by a pause', value: { kind: 'held', by: [] }, isNew: false },
  {
    title: 'came for a card that had closed',
    value: { kind: 'closed', state: 'answered', result: { kind: 'done' } },
    isNew: false,
  },
])('it answers $isNew for an answer that $title', (row) => {
  const result = { kind: 'done', actionID: 'a-1', value: row.value } as const;

  expect(isNewAndDone({ operation: 'kernel.answer', foundBefore: null, result })).toBe(row.isNew);
});
