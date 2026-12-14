import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { buildToolRegistry } from '../build-tool-registry';
import { buildMockJsonToolDefinition } from '../test-utils/build-mock-json-tool-definition';
import { testToolTextValues } from '../test-utils/test-tool-text-values';
import type { ActionQueue, ToolImage } from '../types';
import { readQueuedResult } from './read-queued-result';

function setupTest() {
  const registered = buildToolRegistry(
    [
      buildMockJsonToolDefinition({
        name: 'test.screen',
        execution: 'queued',
        declaration: { effects: ['send'] },
      }),
    ],
    testToolTextValues,
  ).findTool('test.screen');

  invariant(registered, 'the tool is registered');

  const picture: ToolImage = { mediaType: 'image/png', bytes: new Uint8Array([137, 80, 78, 71]) };

  const queue: Pick<ActionQueue, 'waitForOutcome'> = {
    waitForOutcome: () =>
      Promise.resolve({ outcome: 'done', result: { text: 'a note' }, images: [picture] }),
  };

  return { registered, picture, queue };
}

test('it returns the pictures of a finished action beside its result', async () => {
  const ctx = setupTest();

  const settled = await readQueuedResult(ctx.registered, ctx.queue, {
    actionID: 'action-1',
    timeoutMs: 1000,
  });

  expect(settled).toMatchObject({
    reply: { kind: 'typed', result: { text: 'a note' }, images: [ctx.picture] },
  });
});

test('it still checks saved fields against their declared types after a restart', async () => {
  const ctx = setupTest();

  const settled = await readQueuedResult(
    ctx.registered,
    {
      waitForOutcome: () =>
        Promise.resolve({ outcome: 'done', result: { text: false, previous: true } }),
    },
    { actionID: 'action-2', timeoutMs: 0, isRecovery: true },
  );

  expect(settled.outcome).toBe('error');
});

test('it rejects undeclared fields of a fresh action', async () => {
  const ctx = setupTest();

  const settled = await readQueuedResult(
    ctx.registered,
    {
      waitForOutcome: () =>
        Promise.resolve({ outcome: 'done', result: { text: 'Stored', extra: 1 } }),
    },
    { actionID: 'action-3', timeoutMs: 0 },
  );

  expect(settled.outcome).toBe('error');
});
