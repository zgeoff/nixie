import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
    post: (model: JourneyModel, body: string) =>
      fetch(`${model.origin}/v1/messages`, {
        method: 'POST',
        headers: { 'x-api-key': 'home-test-key' },
        body,
      }),
  };
}

test('it answers each request with the next turn, and a request past the last turn with an error', async () => {
  const ctx = await setupTest();

  const model = await ctx.writeModel([
    (body) => ({ blocks: [{ type: 'text', text: `Heard ${body}.` }], stopReason: 'end_turn' }),
  ]);

  const answered = await ctx.post(model, 'peas');
  const text = await answered.text();
  const past = await ctx.post(model, 'beans');

  expect({
    statuses: [answered.status, past.status],
    isTurnAnswered: text.includes('Heard peas.'),
    requests: model.requests,
  }).toStrictEqual({ statuses: [200, 500], isTurnAnswered: true, requests: ['peas', 'beans'] });
});

test('it answers a turn that rejects as a model out of service', async () => {
  const ctx = await setupTest();
  const model = await ctx.writeModel([() => Promise.reject(new Error('the shed is dark'))]);
  const answered = await ctx.post(model, 'peas');

  expect(answered.status).toBe(503);
});

test('it stops the model listener when the test ends', async () => {
  const ctx = await setupTest();
  const model = await ctx.writeModel([]);

  onTestFinished(async () => {
    await expect(fetch(model.origin)).rejects.toThrow();
  });
});

test('it closes the listener even when a later cleanup fails', async () => {
  const ctx = await setupTest();
  const model = await ctx.writeModel([]);

  const failure = new Error('startup failed');

  ctx.stack.defer(() => {
    throw failure;
  });

  await expect(ctx.stack.disposeAsync()).rejects.toBe(failure);
  await expect(fetch(model.origin)).rejects.toThrow();
});
