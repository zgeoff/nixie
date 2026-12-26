import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import invariant from 'tiny-invariant';
import { createTestStack } from './create-test-stack.ts';
import { writeJourneyModel } from './write-journey-model.ts';
import type { JourneyModel, JourneyTurn } from './write-journey-model.ts';

async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'nixie-journey-model-'));

  const stack = createTestStack();

  stack.defer(() => rm(folder, { recursive: true, force: true }));

  return {
    stack,
    writeModel: (turns: readonly JourneyTurn[]) => writeJourneyModel(folder, turns, stack),
    readKey: async (model: JourneyModel) => {
      const key = await Bun.file(model.env['NIXIE_MODEL_KEY_PATH'] ?? '').text();

      return key.trim();
    },

    // asks as the broker does, with the key on the request
    post: (model: JourneyModel, key: string, body: string) =>
      fetch(`${model.env['NIXIE_MODEL_BASE_URL'] ?? ''}/v1/messages`, {
        method: 'POST',
        headers: { 'x-api-key': key },
        body,
      }),
  };
}

test('it answers each request with the next turn, and a request past the last turn with an error', async () => {
  const ctx = await setupTest();

  const model = await ctx.writeModel([
    (body) => ({ blocks: [{ type: 'text', text: `Heard ${body}.` }], stopReason: 'end_turn' }),
  ]);

  const key = await ctx.readKey(model);
  const answered = await ctx.post(model, key, 'peas');
  const text = await answered.text();
  const past = await ctx.post(model, key, 'beans');

  expect({
    statuses: [answered.status, past.status],
    isTurnAnswered: text.includes('Heard peas.'),
    requests: model.requests,
  }).toStrictEqual({ statuses: [200, 500], isTurnAnswered: true, requests: ['peas', 'beans'] });
});

test('it answers a turn that rejects as a model out of service', async () => {
  const ctx = await setupTest();
  const model = await ctx.writeModel([() => Promise.reject(new Error('the shed is dark'))]);
  const key = await ctx.readKey(model);
  const answered = await ctx.post(model, key, 'peas');

  expect(answered.status).toBe(503);
});

test('it stops the model listener when the test ends', async () => {
  const ctx = await setupTest();
  const model = await ctx.writeModel([]);

  const origin = model.env['NIXIE_MODEL_BASE_URL'];

  invariant(origin !== undefined && origin.length > 0, 'the server started');

  onTestFinished(async () => {
    await expect(fetch(origin)).rejects.toThrow();
  });
});

test('it closes the listener even when a later cleanup fails', async () => {
  const ctx = await setupTest();
  const model = await ctx.writeModel([]);

  const origin = model.env['NIXIE_MODEL_BASE_URL'];

  invariant(origin !== undefined, 'the server started');

  const failure = new Error('startup failed');

  ctx.stack.defer(() => {
    throw failure;
  });

  await expect(ctx.stack.disposeAsync()).rejects.toBe(failure);
  await expect(fetch(origin)).rejects.toThrow();
});
