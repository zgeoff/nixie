import { expect, test } from 'bun:test';
import { pickLinkRefusal } from './pick-link-refusal.ts';

test.each([
  { status: 202, reason: 'is still building', advice: 'attach` again until it passes' },
  { status: 502, reason: 'failed to deploy', advice: 'push a fix or press' },
  { status: 410, reason: 'has ended', advice: '--target local' },
  { status: 404, reason: 'is not ready: its link answered 404', advice: 'again in a minute' },
])('it says a preview whose link answers $status $reason', (row) => {
  expect(pickLinkRefusal(row.status)).toStrictEqual({
    reason: row.reason,
    hint: expect.stringContaining(row.advice),
  });
});
