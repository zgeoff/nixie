import { expect, test } from 'bun:test';
import { pickQuietUntil } from './pick-quiet-until.ts';

test('it stays quiet from the latest suggestion you rejected or let lapse', () => {
  const quietUntilMs = pickQuietUntil(
    [
      { ended: { how: 'rejected', atMs: 100 } },
      { ended: { how: 'expired', atMs: 200 } },
      { ended: { how: 'withdrawn', atMs: 900 } },
      { ended: { how: 'approved', atMs: 900 } },
      { ended: null },
    ],
    50,
  );

  expect(quietUntilMs).toBe(250);
});

test('it starts no quiet time for a suggestion that was withdrawn', () => {
  expect(pickQuietUntil([{ ended: { how: 'withdrawn', atMs: 100 } }], 50)).toBeNull();
});
