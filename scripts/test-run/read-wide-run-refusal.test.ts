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
  [['--shard', '1/1', 'src/kettle.test.ts'], {}],
  [['--shard=1/1', 'src/kettle.test.ts'], {}],
  [['--timings', 'timings.json', 'src/kettle.test.ts'], {}],
  [['--parallel-delay', '5', 'src/kettle.test.ts'], {}],
  [[], { RIG_TEST_RUN: '1' }],
  [[], { CI: 'true' }],
  [['src'], { RIG_ALLOW_WIDE_RUN: '1' }],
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

test('it names the files to run, and never a way past the refusal, in its message', () => {
  expect(setupTest().readRefusal(['src'], {})).not.toContain('RIG_ALLOW_WIDE_RUN');
});

test('it gives the CI schedule for the unit, e2e, Docker, browser and Imp tests', () => {
  expect(setupTest().readRefusal(['src'], {})).toContain(
    'CI runs unit tests on pull requests, e2e, Docker and browser tests on pushes to main, and Imp tests daily or on request.',
  );
});

test('it says it could not read the command line when the host has no /proc', () => {
  expect(setupTest().readRefusal(null, {})).toContain(
    "nixie's test preload could not read the command line",
  );
});
