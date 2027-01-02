import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDesk } from '@heynixie/code/test-utils';
import { files } from '@heynixie/files';
import { createOutsideStorage } from '@heynixie/files/test-utils';
import { createKernelPorts } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { TEST_IMAGE, setupTestRuntime } from '@heynixie/sandbox-docker/test-utils';
import { sandboxes } from '@heynixie/sandboxes';
import { threads } from '@heynixie/threads';
import { timers } from '@heynixie/timers';
import { registerTestCleanup, waitFor } from '@zgeoff/testing';
import { createFakeClock } from '@zgeoff/testing/clock';
import invariant from 'tiny-invariant';
import { buildCodeFeature } from './build-code-feature.ts';

// The code feature on the test host, with the sandboxes service on the Docker runtime, which runs
// execs as root, as the code image's VM does. The run's own clock is fake, so a test can pass the
// wall time at once.
async function setupTest() {
  const kernelPorts = createKernelPorts();
  const image = process.env['NIXIE_CODE_IMAGE'] ?? TEST_IMAGE;

  const docker = await setupTestRuntime({ writablePaths: ['/work', '/opt/nixie', '/skills'] });

  const folder = mkdtempSync(join(tmpdir(), 'code-docker-'));

  registerTestCleanup(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const clock = createFakeClock();
  const desk = createDesk();

  const coding = buildCodeFeature({
    runner: { runtime: docker.runtime, image },
    readShownInboxID: () => Promise.resolve('conversation'),
    clock,
    onFailure: () => {},
    ...desk.ports,
  });

  // Each container of a sandbox this test's runtime made, so another run on the same Docker daemon
  // never counts here, with the running ones alone or the stopped ones too.
  const listContainers = (filter: 'all' | 'running') =>
    [...docker.made].flatMap((id) =>
      Bun.spawnSync([
        'docker',
        'ps',
        ...(filter === 'all' ? ['-a'] : []),
        '-q',
        '--filter',
        `label=nixie.sandboxes.id=${id}`,
      ])
        .stdout.toString()
        .trim()
        .split('\n')
        .filter((container) => container !== ''),
    );

  const filing = files.create({
    storage: createOutsideStorage().storage,
    threadType: 'threads.thread',
    scrubBytes: (bytes) => bytes,
    uploads: [],
  });

  const testHost = await startTestHost({
    ports: kernelPorts,
    services: [
      timers.create({ readZone: () => Promise.resolve('UTC') }),
      threads.create({
        capability: kernelPorts.capability,
        worker: 'assistant',
        isUserMessage: (id) => id === 'user',
        operationsFor: () => [],
        isKindNamed: () => true,
        wakeLimit: { times: 1 },
        giveFiles: filing.give,
      }),
      filing,
      sandboxes.create({ runtime: docker.runtime, onFailure: () => {} }),
    ],
    features: [coding.feature, desk.feature],
    actors: [
      { id: 'assistant', label: 'Assistant' },
      { id: 'user', label: 'you' },
    ],
  });

  return {
    clock,
    skills: desk.skills,
    run: testHost.host.capability({ id: 'assistant', label: 'Assistant' }, ['code.run'], {
      cause: [{ type: 'threads.thread', id: 'conversation' }],
    }),
    open: (file: string) =>
      testHost.host
        .capability({ id: 'user', label: 'you' }, ['files.open'])
        .actByName('files.open', { file }),
    stop: () => testHost.host.stop({ graceMs: 0 }),
    readRunProcesses: () =>
      listContainers('running')
        .map((container) => Bun.spawnSync(['docker', 'top', container]).stdout.toString())
        .join(''),
    readLeftSandboxes: () => listContainers('all').join('\n'),
  };
}

test('it runs a bash program as the code user in the work folder, and returns its output', async () => {
  const ctx = await setupTest();

  const result = await ctx.run.act('code.run', {
    language: 'bash',
    program: 'id -u; pwd; echo oops >&2; exit 3',
  });

  expect(result).toMatchObject({
    kind: 'done',
    value: {
      kind: 'ran',
      exitCode: 3,
      stdout: { text: '1000\n/work\n' },
      stderr: { text: 'oops\n' },
      limit: null,
    },
  });
});

test('it copies a file of an earlier run into a javascript program that reads it', async () => {
  const ctx = await setupTest();

  const first = await ctx.run.act('code.run', {
    language: 'bash',
    program: 'printf "apples,3" > out/orders.csv',
  });

  invariant(first.kind === 'done', 'the first run wrote a file');

  const [written] = first.value.files;

  invariant(written !== undefined, 'the first run wrote one file');

  const second = await ctx.run.act('code.run', {
    language: 'javascript',
    program: "console.log(require('node:fs').readFileSync('data/orders.csv', 'utf8'));",
    files: [{ path: 'data/orders.csv', fileID: written.fileID }],
  });

  expect(second).toMatchObject({
    kind: 'done',
    value: { kind: 'ran', stdout: { text: 'apples,3\n' } },
  });
});

test('it returns each file a typescript program writes under out/', async () => {
  const ctx = await setupTest();

  const result = await ctx.run.act('code.run', {
    language: 'typescript',
    program: String.raw`await Bun.write('out/totals.csv', 'pears,2\n'); await Bun.write('out/notes/a.txt', 'ok');`,
  });

  invariant(result.kind === 'done', `the run ended ${result.kind}`);

  const opened = [];

  for (const file of result.value.files) {
    const one = await ctx.open(file.fileID);

    const value = one.kind === 'done' ? one.value : one.kind;

    opened.push(value);
  }

  expect(opened).toStrictEqual([
    { name: 'a.txt', mediaType: 'text/plain', bytes: 2 },
    { name: 'totals.csv', mediaType: 'text/csv', bytes: 8 },
  ]);
});

test('it keeps no file, and names the limit, when out/ holds more than 50 files', async () => {
  const ctx = await setupTest();

  const result = await ctx.run.act('code.run', {
    language: 'bash',
    program: 'for i in $(seq 1 51); do echo x > out/f$i.txt; done',
  });

  expect(result).toMatchObject({
    kind: 'done',
    value: { kind: 'ran', limit: { kind: 'files' }, files: [] },
  });
});

test('it stops a program at its wall time', async () => {
  const ctx = await setupTest();

  const running = ctx.run.act('code.run', { language: 'bash', program: 'sleep 300' });

  await waitFor(() => {
    expect(ctx.readRunProcesses()).toContain('sleep 300');
  });

  ctx.clock.advance(60_000);

  const result = await running;

  expect(result).toMatchObject({
    kind: 'done',
    value: { kind: 'ran', limit: { kind: 'wall_time' } },
  });
});

test('it runs the program with no network but the loopback', async () => {
  const ctx = await setupTest();
  const result = await ctx.run.act('code.run', { language: 'bash', program: 'ls /sys/class/net' });

  expect(result).toMatchObject({ kind: 'done', value: { kind: 'ran', stdout: { text: 'lo\n' } } });
});

test('it destroys each run sandbox before it answers', async () => {
  const ctx = await setupTest();

  await ctx.run.act('code.run', { language: 'bash', program: 'true' });
  await ctx.run.act('code.run', { language: 'bash', program: 'true' });

  expect(ctx.readLeftSandboxes()).toBe('');
});

test('it leaves out a file whose name is in a broken encoding, and keeps the output and the others', async () => {
  const ctx = await setupTest();

  const result = await ctx.run.act('code.run', {
    language: 'bash',
    program: String.raw`echo watered; echo a > out/beds.csv; echo b > "$(printf 'out/fr\xffst.csv')"`,
  });

  expect(result).toMatchObject({
    kind: 'done',
    value: {
      stdout: { text: 'watered\n' },
      files: [{ path: 'out/beds.csv' }],
      filesLeftOut: 1,
    },
  });
});

test('it puts each skill under /skills, where the program reads it and can neither change nor add to it', async () => {
  const ctx = await setupTest();

  ctx.skills.set('screens:widgets', {
    threadID: 'conversation',
    skill: {
      files: new Map([
        ['SKILL.md', 'Draw beds.\n'],
        ['colours/green.txt', 'moss\n'],
      ]),
    },
  });

  const result = await ctx.run.act('code.run', {
    language: 'bash',
    program: [
      'cd /skills/screens:widgets',
      'cat SKILL.md colours/green.txt',
      'echo x >> SKILL.md || echo no-change',
      'touch colours/red.txt || echo no-add',
      'rm -f SKILL.md || echo no-remove',
      'mv /skills/screens:widgets /skills/other || echo no-move',
    ].join('\n'),
    skills: ['screens:widgets'],
  });

  expect(result).toMatchObject({
    kind: 'done',
    value: { stdout: { text: 'Draw beds.\nmoss\nno-change\nno-add\nno-remove\nno-move\n' } },
  });
});

// The fallback Bun image lacks Python and pandas.
test.skipIf(process.env['NIXIE_CODE_IMAGE'] === undefined)(
  'it runs a python program with pandas in the code image, with no network',
  async () => {
    const ctx = await setupTest();

    const result = await ctx.run.act('code.run', {
      language: 'python',
      program: [
        'import importlib.util, os, pandas, platform, shutil',
        "assert platform.python_version() == '3.15.3'",
        "assert importlib.util.find_spec('ensurepip') is None",
        "assert importlib.util.find_spec('pip') is None",
        "assert shutil.which('pip3.15') is None",
        "frame = pandas.DataFrame({'crop': ['pea', 'bean'], 'rows': [3, 5]})",
        "frame.to_csv('out/rows.csv', index=False)",
        "print(int(frame['rows'].sum()), os.getuid(), sorted(os.listdir('/sys/class/net')))",
      ].join('\n'),
    });

    expect(result).toMatchObject({
      kind: 'done',
      value: {
        kind: 'ran',
        exitCode: 0,
        stdout: { text: "8 1000 ['lo']\n" },
        files: [{ path: 'out/rows.csv' }],
      },
    });
  },
);

test('it ends a running program and destroys its sandbox before a clean stop returns', async () => {
  const ctx = await setupTest();

  const running = ctx.run.act('code.run', { language: 'bash', program: 'sleep 300; echo watered' });

  await waitFor(() => {
    expect(ctx.readRunProcesses()).toContain('sleep 300');
  });

  const report = await ctx.stop();

  const left = { sandboxes: ctx.readLeftSandboxes(), processes: ctx.readRunProcesses() };

  const result = await running;

  expect({ report, left, result: result.kind }).toStrictEqual({
    report: { abandoned: [], errors: [] },
    left: { sandboxes: '', processes: '' },
    result: 'stopped',
  });
});
