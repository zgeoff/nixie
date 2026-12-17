import { expect, test } from 'bun:test';
import type { FileSpec } from '@heynixie/sandbox';
import { TEST_IMAGE, setupTestSandboxes } from '@heynixie/sandbox/test-utils';
import { waitFor } from '@zgeoff/testing';
import { createFakeClock } from '@zgeoff/testing/clock';
import type { CodeLanguage } from '../types.ts';
import { runCodeProgram } from './run-code-program.ts';

async function setupTest() {
  const clock = createFakeClock();

  const sandboxes = await setupTestSandboxes(() => ({ path: '/nonexistent/tools.sock' }), {
    writablePaths: ['/work', '/opt/nixie'],
  });

  const sandbox = await sandboxes.create({
    image: TEST_IMAGE,
    owner: 'code-run-test',
    limits: { vcpus: 1, memoryMiB: 512, diskMiB: 1024 },
    toolRoute: false,
  });

  const run = (language: CodeLanguage, program: string, files: readonly FileSpec[] = []) =>
    runCodeProgram({ sandbox, clock, language, program, files, stop: new AbortController() });

  return { clock, run };
}

test('it runs a bash program as the code user in the work folder, and returns its output', async () => {
  const ctx = await setupTest();
  const ran = await ctx.run('bash', 'id -u; pwd; echo oops >&2; exit 3');

  expect({
    code: ran.exit.code,
    stdout: Buffer.from(ran.exit.stdout.bytes).toString(),
    stderr: Buffer.from(ran.exit.stderr.bytes).toString(),
    didStop: ran.didStop,
  }).toStrictEqual({ code: 3, stdout: '1000\n/work\n', stderr: 'oops\n', didStop: false });
});

test('it copies each input file into the work folder before a javascript program reads it', async () => {
  const ctx = await setupTest();

  const ran = await ctx.run(
    'javascript',
    "console.log(require('node:fs').readFileSync('data/orders.csv', 'utf8').trim());",
    [{ path: '/work/data/orders.csv', content: new TextEncoder().encode('apples,3\n') }],
  );

  expect(Buffer.from(ran.exit.stdout.bytes).toString()).toBe('apples,3\n');
});

test('it lists and copies out each file a typescript program writes under out/', async () => {
  const ctx = await setupTest();

  const ran = await ctx.run(
    'typescript',
    String.raw`await Bun.write('out/totals.csv', 'pears,2\n'); await Bun.write('out/notes/a.txt', 'ok');`,
  );

  expect({
    listed: ran.listed,
    copied: ran.copied.map((bytes) => Buffer.from(bytes).toString()),
  }).toStrictEqual({
    listed: [
      { path: 'out/notes/a.txt', bytes: 2 },
      { path: 'out/totals.csv', bytes: 8 },
    ],
    copied: ['ok', 'pears,2\n'],
  });
});

test('it lists but copies no file when out/ holds more than 50 files', async () => {
  const ctx = await setupTest();
  const ran = await ctx.run('bash', 'for i in $(seq 1 51); do echo x > out/f$i.txt; done');

  expect({ listed: ran.listed.length, copied: ran.copied }).toStrictEqual({
    listed: 51,
    copied: [],
  });
});

test('it stops a program at its wall time', async () => {
  const ctx = await setupTest();

  const running = ctx.run('bash', 'sleep 300');

  await waitFor(() => {
    expect(ctx.clock.countPending()).toBe(1);
  });

  ctx.clock.advance(60_000);

  const ran = await running;

  expect(ran.didStop).toBeTrue();
});

test('it runs the program with no network but the loopback', async () => {
  const ctx = await setupTest();
  const ran = await ctx.run('bash', 'ls /sys/class/net');

  expect(Buffer.from(ran.exit.stdout.bytes).toString()).toBe('lo\n');
});
