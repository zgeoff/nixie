import { expect, onTestFinished, test } from 'bun:test';
import { join } from 'node:path';
import { runStoreRestore } from './run-store-restore.ts';
import { startModelAPI } from './start-model-api.ts';
import { createTestProgram } from './test-utils/create-test-program.ts';

async function setupTest() {
  const program = await createTestProgram();
  const runner = await program.createRunner();

  await runner.reset('scripted');

  const model = startModelAPI({ model: 'scripted', port: 0, realURL: null, onRefused: () => {} });

  onTestFinished(model.stop);

  const ask = () =>
    fetch(model.url, {
      method: 'POST',
      body: '{"system":"Orchard","messages":[{"role":"user","content":"Pick plums?"}]}',
    });

  return { runner, model, ask, backupPath: program.backupPath };
}

test('it keeps model requests and queued replies when nixie refuses a restore', async () => {
  const ctx = await setupTest();

  ctx.model.addReplies({ text: 'Yes.' }, { text: 'Still waiting.' });

  await ctx.ask();

  const restoring = runStoreRestore(ctx.runner, ctx.model, '/fetched', false);

  await expect(restoring).rejects.toThrow('refused');

  expect(ctx.model.requests).toHaveLength(1);

  const answer = await ctx.ask();
  const text = await answer.text();

  expect(text).toContain('Still waiting.');
});

test('it clears model requests and queued replies when a restore succeeds', async () => {
  const ctx = await setupTest();

  ctx.model.addReplies({ text: 'Yes.' }, { text: 'Discard me.' });

  await ctx.ask();

  await runStoreRestore(ctx.runner, ctx.model, '/fetched', true);

  expect(ctx.model.requests).toHaveLength(0);

  const answer = await ctx.ask();

  expect(answer.status).toBe(400);
  expect(ctx.model.requests).toHaveLength(1);
});

test('it clears model requests and queued replies when a restore onto a fresh installation fails', async () => {
  const ctx = await setupTest();

  ctx.model.addReplies({ text: 'Yes.' }, { text: 'Discard me.' });

  await ctx.ask();
  await Bun.write(join(ctx.backupPath, 'full-disk'), '');

  const restoring = runStoreRestore(ctx.runner, ctx.model, ctx.backupPath, true);

  await expect(restoring).rejects.toThrow('the disk is full');

  const answer = await ctx.ask();

  expect(answer.status).toBe(400);
  expect(ctx.model.requests).toHaveLength(1);
});
