import { expect, test } from 'bun:test';
import { isServerTestRun } from './is-server-test-run';

test.each([
  { args: [], expected: true },
  { args: ['--parallel=4'], expected: true },
  {
    args: ['./apps/server/src/test-utils/read-test-bundle.test.ts'],
    expected: true,
  },
  { args: ['./libs/clock/src/format-age.test.ts'], expected: false },
  {
    args: ['./libs/clock/src/format-age.test.ts', './apps/server/src/a.test.ts'],
    expected: true,
  },
  { args: ['.agent-sdk.test.ts', '.agent-sdk.test.tsx'], expected: true },
  { args: ['--randomize', '.bundle.test.ts', '.bundle.test.tsx'], expected: true },
  { args: ['.userns.test.ts', '.userns.test.tsx'], expected: false },
])('it answers $expected for the run $args', (row) => {
  expect(isServerTestRun(row.args)).toBe(row.expected);
});
