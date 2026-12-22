import { expect, test } from 'bun:test';
import { toKeylessPayload } from './to-keyless-payload.ts';

test('it takes the key out of a saved file and keeps the rest', () => {
  expect(
    toKeylessPayload(
      { kind: 'files.saved' },
      { name: 'beds.png', key: 'c2hlZA==', durationMs: null },
    ),
  ).toStrictEqual({ name: 'beds.png', durationMs: null });
});

test("it leaves another event's payload as it is", () => {
  expect(toKeylessPayload({ kind: 'garden.planted' }, { key: 'C major' })).toStrictEqual({
    key: 'C major',
  });
});
