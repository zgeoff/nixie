import { expect, test } from 'bun:test';
import { formatHealthStatus } from './format-health-status.ts';
import type { HealthRead } from './types.ts';

test.each<[HealthRead['status'], boolean, string]>([
  ['ready', true, 'All is well.'],
  ['ready', false, 'nixie works, and something needs a look.'],
  ['degraded', false, 'nixie works, but something it needs isn’t well.'],
  ['unready', false, 'nixie can’t work right now.'],
])('it says how a %s nixie is when every part being ready is %p', (status, isReady, sentence) => {
  const part = isReady
    ? { part: 'turns', isReady: true as const }
    : { part: 'turns', isReady: false as const, reason: 'the last 3 turns failed' };

  expect(formatHealthStatus({ status, parts: [part] })).toBe(sentence);
});
