import { expect, test } from 'bun:test';
import { readWideRunRefusal } from './read-wide-run-refusal.ts';

function setupTest() {
  return {
    readRefusal: (args: readonly string[] | null, environment: Record<string, string>) =>
      readWideRunRefusal({
        environment,
        args,
        cwd: '/repo',
        probeFile: (path) => ['/repo/src/kettle.test.ts', '/repo/src/kettle.ts'].includes(path),
      }),
  };
}

test.each([
  [['src/kettle.test.ts'], {}],
  [['./src/kettle.test.ts', '-t', 'boils', '--timeout', '9000'], {}],
  [['/repo/src/kettle.test.ts'], {}],
  [['--retry', '1', 'src/kettle.test.ts'], {}],
  [['--parallel', 'src/kettle.test.ts'], {}],
  [[], { RIG_TEST_RUN: '1' }],
  [[], { CI: 'true' }],
  [['src'], { RIG_ALLOW_WIDE_RUN: '1' }],
  [null, {}],
])('it lets bun test %p go ahead given %p', (args, environment) => {
  expect(setupTest().readRefusal(args, environment)).toBeNull();
});

test.each([
  [[], {}],
  [[], { CI: 'false' }],
  [[], { RIG_ALLOW_WIDE_RUN: '0' }],
  [['--no-isolate'], {}],
  [['src'], {}],
  [['kettle'], {}],
  [['src/kettle.ts'], {}],
  [['src/missing.test.ts'], {}],
  [['src/kettle.test.ts', 'src'], {}],
  [['../elsewhere/kettle.test.ts'], {}],
  [['src/kettle.test.ts', ''], {}],
  [['-t', '--timeout', '.', 'src/kettle.test.ts'], {}],
  [[], { RIG_TEST_RUN: '0' }],
  [['--parallel', '.', '--parallel=1', 'src/kettle.test.ts'], {}],
])('it refuses bun test %p given %p', (args, environment) => {
  expect(setupTest().readRefusal(args, environment)).toStartWith(
    'You may be running in a small sandbox.',
  );
});
