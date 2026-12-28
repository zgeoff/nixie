import { expect, test } from 'bun:test';
import { createTestIDs, withActorIDs } from './create-test-ids.ts';

test('it draws a new uuid each time, and the same ones in a new source', () => {
  const first = createTestIDs();
  const second = createTestIDs();
  const drawn = [first.uuid(), first.uuid(), second.uuid()];

  expect(drawn).toStrictEqual([
    '00000000-0000-4000-8000-000000000001',
    '00000000-0000-4000-8000-000000000002',
    '00000000-0000-4000-8000-000000000001',
  ]);
});

test('it draws different bytes on each call', () => {
  const ids = createTestIDs();

  expect(ids.bytes(4)).not.toStrictEqual(ids.bytes(4));
});

test('it draws a thousand byte strings with no repeat', () => {
  const ids = createTestIDs();

  const drawn = new Set(Array.from({ length: 1000 }, () => ids.bytes(4).join(',')));

  expect(drawn.size).toBe(1000);
});

test('it draws the actor IDs in order before taking IDs from the source', () => {
  const ids = withActorIDs(createTestIDs(), ['you', 'assistant']);

  expect([ids.uuid(), ids.uuid(), ids.uuid()]).toStrictEqual([
    'you',
    'assistant',
    '00000000-0000-4000-8000-000000000001',
  ]);
});
