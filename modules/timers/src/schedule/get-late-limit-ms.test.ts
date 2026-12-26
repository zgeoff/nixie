import { expect, test } from 'bun:test';
import { getLateLimitMs } from './get-late-limit-ms.ts';

test.each([
  [{ repeat: { frequency: 'hourly' }, catchUp: 'once' }, 30 * 60_000],
  [{ repeat: { frequency: 'hourly' }, catchUp: 'skip' }, 60_000],
  [{ repeat: { frequency: 'minutely' }, catchUp: 'once' }, 60_000],
] as const)('it lets a time of %j come %p ms late', (schedule, limitMs) => {
  expect(getLateLimitMs(schedule)).toBe(limitMs);
});
