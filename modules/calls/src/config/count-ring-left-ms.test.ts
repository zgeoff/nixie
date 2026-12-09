import { expect, test } from 'bun:test';
import { countRingLeftMs } from './count-ring-left-ms';

test.each([
  { name: 'the whole ring when it starts', nowMs: 1000, leftMs: 30_000 },
  { name: '1 ms just before the ring is up', nowMs: 30_999, leftMs: 1 },
  { name: '0 when the ring is up', nowMs: 31_000, leftMs: 0 },
  { name: '0 after the ring is up', nowMs: 90_000, leftMs: 0 },
])('#countRingLeftMs counts $name', (row) => {
  expect(countRingLeftMs({ ring_seconds: 30 }, { startedAtMs: 1000 }, row.nowMs)).toBe(row.leftMs);
});

test('#countRingLeftMs counts 45 s for a ring with no voice config', () => {
  expect(countRingLeftMs(null, { startedAtMs: 0 }, 0)).toBe(45_000);
});
