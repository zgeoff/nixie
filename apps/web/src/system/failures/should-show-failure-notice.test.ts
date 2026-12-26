import { expect, test } from 'bun:test';
import { shouldShowFailureNotice } from './should-show-failure-notice.ts';

test.each([
  ['nothing that fails', [], false],
  ['a failure of 9 minutes', [{ sinceMs: 60_000 }], false],
  ['a failure of 10 minutes', [{ sinceMs: 0 }], true],
  ['a new failure beside one of 10 minutes', [{ sinceMs: 600_000 }, { sinceMs: 0 }], true],
  ['a hook that failed just now', [{ sinceMs: 600_000, notRetried: true as const }], true],
  ['an index that stopped just now', [{ sinceMs: 600_000, untilRestart: true as const }], true],
])('it answers for %s', (_name, failing, expected) => {
  expect(shouldShowFailureNotice(failing, 600_000)).toBe(expected);
});
