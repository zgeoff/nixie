import { expect, test } from 'bun:test';
import { buildMockActionRecord } from './build-mock-action-record.ts';

test('it builds a finished action with no rulings and no sends', () => {
  expect(buildMockActionRecord()).toMatchObject({
    id: 'action-1',
    result: 'done',
    rulings: [],
    sends: [],
  });
});

test('it takes the fields a test sets over its defaults', () => {
  expect(buildMockActionRecord({ result: 'denied' })).toMatchObject({ result: 'denied' });
});
