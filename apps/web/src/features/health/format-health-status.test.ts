import { expect, test } from 'bun:test';
import { formatHealthStatus } from './format-health-status.ts';
import type { HealthRead } from './types.ts';

test.each<[HealthRead, string]>([
  [{ status: 'ready', parts: [{ part: 'turns', isReady: true }] }, 'All is well.'],
  [
    {
      status: 'ready',
      parts: [{ part: 'turns', isReady: false, reason: 'the last 3 turns failed' }],
    },
    'nixie works, and something needs a look.',
  ],
  [
    {
      status: 'degraded',
      parts: [{ part: 'sandboxes', isReady: false, reason: 'The sandbox host does not answer.' }],
    },
    'nixie works, but something it needs isn’t well.',
  ],
  [
    { status: 'unready', parts: [{ part: 'store', isReady: false, reason: 'the check failed' }] },
    'nixie can’t work right now.',
  ],
])('it says how nixie is from the report %j', (report, sentence) => {
  expect(formatHealthStatus(report)).toBe(sentence);
});
