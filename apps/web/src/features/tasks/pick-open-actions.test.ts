import { expect, test } from 'bun:test';
import { pickOpenActions } from './pick-open-actions.ts';
import { buildMockAction } from './test-utils/build-mock-action.ts';

test.each([
  { action: { result: 'asked' }, group: 'queued' },
  { action: { result: 'sending', state: 'queued' }, group: 'queued' },
  { action: { result: 'sending', state: 'attempting' }, group: 'begun' },
  { action: { result: 'sending', state: 'waiting-answer' }, group: 'queued' },
  { action: { result: 'preparing' }, group: 'begun' },
] as const)('it counts $action as $group', (row) => {
  const record = buildMockAction({ id: 'a-1', sentence: 'Dig a bed', ...row.action });

  expect(pickOpenActions([record])).toStrictEqual({
    queued: [],
    begun: [],
    [row.group]: [record],
  });
});
