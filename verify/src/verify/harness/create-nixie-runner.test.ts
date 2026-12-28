import { expect, onTestFinished, test } from 'bun:test';
import { readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createTempDir } from '@zgeoff/testing/fs';
import { createNixieRunner } from './create-nixie-runner.ts';
import { runStoreRestore } from './run-store-restore.ts';
import { startModelAPI } from './start-model-api.ts';

async function setupTest() {
  const folder = createTempDir('nixie-runner').path;
  const cliPath = join(folder, 'program.js');
  const dataPath = join(folder, 'data', 'nixie.db');
  const lines: string[] = [];

  // A stand-in for nixie's program: it writes its store at the install, and says at the start how
  // far its clock was moved before.
  const program = `
const path = process.env.NIXIE_DATA_PATH;
const command = process.argv[2];

if (command === 'install') {
  await Bun.write(path, 'empty');
}

if (command === 'restore') {
  if (await Bun.file(path).exists()) {
    console.log('refused apart-older: set the store aside');
    process.exit(1);
  }

  await Bun.write(path, 'a backup');
}

if (command === 'enrol-code') {
  console.log('enrolment code FERN-42, works once');
}

if (command === 'start') {
  process.on('message', () => {});
  console.log('skipped ' + process.env.NIXIE_TEST_SKIPPED_MS);
  console.log('stand-ins ' + process.env.NIXIE_TEST_STAND_INS);
  console.log(JSON.stringify({ event: 'nixie.serving', url: 'http://localhost:43210' }));
  setInterval(() => {}, 1000);
}

if (command !== 'start') {
  process.exit(0);
}
`;

  await writeFile(cliPath, program);

  return {
    lines,
    dataPath,

    // the runner that each start of the program makes
    createRunner: async () => {
      const runner = await createNixieRunner({
        cliPath,
        env: {
          PATH: process.env['PATH'],
          NIXIE_DATA_PATH: dataPath,
          NIXIE_ROOT_KEY_PATH: join(folder, 'data', 'root.key'),
          NIXIE_MODEL_KEY_PATH: join(folder, 'data', 'model.key'),
          NIXIE_IMPD_TOKEN_PATH: join(folder, 'data', 'impd.token'),
        },
        standIns: { 'https://api.orchard.test': 'http://127.0.0.1:9' },
        port: 0,
        model: 'real',
        onLine: (line) => {
          lines.push(line);
        },
      });

      onTestFinished(runner.stop);

      return runner;
    },
  };
}

test('it keeps the store, the model and the moved clock for the next start of the program', async () => {
  const ctx = await setupTest();
  const first = await ctx.createRunner();

  await first.reset('scripted');

  await writeFile(ctx.dataPath, 'a conversation');

  await first.start();

  first.advanceClock(60_000);

  await first.stop();

  const next = await ctx.createRunner();

  await next.start();

  expect({
    model: next.readModel(),
    store: await Bun.file(ctx.dataPath).text(),
    skipped: ctx.lines.filter((line) => line.startsWith('skipped')),
  }).toStrictEqual({
    model: 'scripted',
    store: 'a conversation',
    skipped: ['skipped 0', 'skipped 60000'],
  });
});

test('it tells nixie the address that stands in for an origin', async () => {
  const ctx = await setupTest();
  const runner = await ctx.createRunner();

  await runner.start();

  expect(ctx.lines).toContain('stand-ins {"https://api.orchard.test":"http://127.0.0.1:9"}');
});

test('it moves the clock while nixie is off, for its next start', async () => {
  const ctx = await setupTest();
  const runner = await ctx.createRunner();

  await runner.start();
  await runner.stop();

  runner.advanceClockWhileOff(60_000);

  await runner.start();

  const kept: unknown = await Bun.file(join(ctx.dataPath, '..', 'kept.json')).json();

  expect({
    kept,
    skipped: ctx.lines.filter((line) => line.startsWith('skipped')),
  }).toStrictEqual({
    kept: { model: 'real', skippedMs: 60_000 },
    skipped: ['skipped 0', 'skipped 60000'],
  });
});

test('it installs an empty store on the real time at a reset, and keeps nothing of the last one', async () => {
  const ctx = await setupTest();
  const runner = await ctx.createRunner();

  await runner.start();

  runner.advanceClock(60_000);

  await runner.updateSandboxHost('off');
  await runner.updateDisk('full');

  await writeFile(ctx.dataPath, 'a conversation');

  await Bun.write(join(ctx.dataPath, '..', 'files', 'orchard.txt'), 'pears');
  await runner.stop();
  await runner.reset('scripted');

  const names = await readdir(join(ctx.dataPath, '..'));

  expect({
    names: names.toSorted(),
    store: await Bun.file(ctx.dataPath).text(),
    skippedMs: runner.readSkippedMs(),
  }).toStrictEqual({
    names: ['impd.token', 'kept.json', 'model.key', 'nixie.db', 'root.key'],
    store: 'empty',
    skippedMs: 0,
  });
});

test('it installs again when the last install never ended', async () => {
  const ctx = await setupTest();
  const first = await ctx.createRunner();

  await Bun.file(join(ctx.dataPath, '..', 'kept.json')).delete();

  await writeFile(ctx.dataPath, 'half a store');

  await first.stop();
  await ctx.createRunner();

  const store = await Bun.file(ctx.dataPath).text();

  expect(store).toBe('empty');
});

test('it keeps the store when nixie refuses the backup, and says why', async () => {
  const ctx = await setupTest();
  const runner = await ctx.createRunner();

  const restoring = runner.restore('/fetched', { setsStoreAside: false });

  await expect(restoring).rejects.toThrow('refused apart-older: set the store aside');

  const store = await Bun.file(ctx.dataPath).text();

  expect(store).toBe('empty');
});

test('it keeps model requests and queued replies until a restore succeeds', async () => {
  const ctx = await setupTest();
  const runner = await ctx.createRunner();

  await runner.reset('scripted');

  const model = startModelAPI({ model: 'scripted', realURL: null, onRefused: () => {} });

  onTestFinished(model.stop);

  const ask = () =>
    fetch(model.url, {
      method: 'POST',
      body: '{"system":"Orchard","messages":[{"role":"user","content":"Pick plums?"}]}',
    });

  model.addReplies({ text: 'Yes.' }, { text: 'Still waiting.' }, { text: 'Discard me.' });

  await ask();

  await expect(runStoreRestore(runner, model, '/fetched', false)).rejects.toThrow('refused');

  expect(model.requests).toHaveLength(1);

  const kept = await ask();
  const text = await kept.text();

  expect(text).toContain('Still waiting.');

  await runStoreRestore(runner, model, '/fetched', true);

  expect(model.requests).toHaveLength(0);

  const answer = await ask();

  expect(answer.status).toBe(400);
  expect(model.requests).toHaveLength(1);
});

test('it puts a backup in place of a store that it set aside', async () => {
  const ctx = await setupTest();
  const runner = await ctx.createRunner();

  await runner.restore('/fetched', { setsStoreAside: true });

  const names = await readdir(join(ctx.dataPath, '..'));
  const store = await Bun.file(ctx.dataPath).text();

  expect({ store, aside: names.filter((name) => name.endsWith('.aside')) }).toStrictEqual({
    store: 'a backup',
    aside: [],
  });
});

test('it moves no clock, and keeps no move, after a signal ended nixie', async () => {
  const ctx = await setupTest();
  const runner = await ctx.createRunner();

  await runner.start();
  await runner.stop();

  expect(() => {
    runner.advanceClock(60_000);
  }).toThrow();

  const kept: unknown = await Bun.file(join(ctx.dataPath, '..', 'kept.json')).json();

  expect(kept).toStrictEqual({ model: 'real', skippedMs: 0 });
});
