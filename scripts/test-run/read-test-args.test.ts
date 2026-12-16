import { expect, test } from 'bun:test';
import { readTestArgs } from './read-test-args.ts';

function setupTest(files: Record<string, readonly string[]>) {
  return {
    readArgs: () =>
      readTestArgs({
        readText: (path) => (path in files ? `${(files[path] ?? []).join('\0')}\0` : null),
        parentPid: 4417,
      }),
  };
}

test('it reads the arguments after test from the command line', () => {
  const ctx = setupTest({
    '/proc/self/cmdline': ['/usr/bin/bun', 'test', '--no-isolate', 'modules/notebook'],
  });

  expect(ctx.readArgs()).toStrictEqual(['--no-isolate', 'modules/notebook']);
});

test("it reads a parallel worker's arguments from its parent", () => {
  const ctx = setupTest({
    '/proc/self/cmdline': ['/usr/bin/bun', 'test', '--test-worker', '--preload', './pre.ts'],
    '/proc/4417/cmdline': ['/usr/bin/bun', 'test', '--parallel=2', 'modules/notebook'],
  });

  expect(ctx.readArgs()).toStrictEqual(['--parallel=2', 'modules/notebook']);
});

test('it keeps an empty argument, which bun test reads as a filter that matches every file', () => {
  const ctx = setupTest({
    '/proc/self/cmdline': ['/usr/bin/bun', 'test', 'src/kettle.test.ts', ''],
  });

  expect(ctx.readArgs()).toStrictEqual(['src/kettle.test.ts', '']);
});

test('it reads its own arguments when a test name pattern holds --test-worker', () => {
  const ctx = setupTest({
    '/proc/self/cmdline': ['/usr/bin/bun', 'test', '-t', '--test-worker', 'src'],
  });

  expect(ctx.readArgs()).toStrictEqual(['-t', '--test-worker', 'src']);
});

test('it returns null on a host with no /proc', () => {
  const ctx = setupTest({});

  expect(ctx.readArgs()).toBeNull();
});
