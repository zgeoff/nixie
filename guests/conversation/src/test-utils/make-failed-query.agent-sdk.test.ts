import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { GuestFrame } from '@heynixie/wire/guest';
import { buildMockTurnFrame } from '@heynixie/wire/test-utils';
import { runTurn } from '../turn/run-turn';
import { createStubToolServer } from './create-stub-tool-server';
import { makeFailedQuery } from './make-failed-query';
import { startStubModel } from './start-stub-model';

async function setupTest() {
  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  const home = await mkdtemp(join(tmpdir(), 'nixie-failed-query-'));

  stack.defer(() => rm(home, { recursive: true, force: true }));

  const model = stack.adopt(startStubModel(), (stub) => stub.stop());
  const frames: GuestFrame[] = [];

  return { home, model, frames, tools: createStubToolServer() };
}

test('it makes the turn that runs it fail with the error it was given', async () => {
  const ctx = await setupTest();

  ctx.model.addReplies({ text: 'APPLE' });

  await runTurn(buildMockTurnFrame({ profile: { baseURL: ctx.model.url } }), {
    env: {
      HOME: ctx.home,
      PATH: process.env['PATH'] ?? '',
      ANTHROPIC_API_KEY: 'imp-placeholder',
    },
    toolServer: ctx.tools.config,
    messages: new TransformStream().readable,
    emit: (frame) => {
      ctx.frames.push(frame);

      return Promise.resolve();
    },
    runQuery: makeFailedQuery('the tool crashed'),
  });

  expect(ctx.frames.at(-1)).toStrictEqual({
    type: 'failed',
    reason: 'error',
    detail: 'the tool crashed',
  });
});
