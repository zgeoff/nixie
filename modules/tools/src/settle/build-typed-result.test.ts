import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { buildToolRegistry } from '../build-tool-registry';
import { buildMockJsonToolDefinition } from '../test-utils/build-mock-json-tool-definition';
import { testToolTextValues } from '../test-utils/test-tool-text-values';
import { buildTypedResult } from './build-typed-result';
import { readQueuedResult } from './read-queued-result';

function setupTest() {
  const registered = buildToolRegistry(
    [
      buildMockJsonToolDefinition({
        name: 'test.read',
        execution: 'queued',
        declaration: { effects: ['send'] },
      }),
    ],
    testToolTextValues,
  ).findTool('test.read');

  invariant(registered, 'the tool is registered');

  return { registered };
}

test('it refuses a result past the ceiling, and names the tool and its size', () => {
  const ctx = setupTest();
  const settled = buildTypedResult(ctx.registered, { result: { text: 'a'.repeat(199_990) } }, null);

  expect(settled).toMatchObject({
    outcome: 'error',
    reply: {
      kind: 'text',
      isError: true,
      text: expect.stringContaining(
        'the tool test.read returned a result of 200,001 characters, which is more than the conversation can take. Call it again for less',
      ),
    },
  });
});

test('it keeps a result at the ceiling', () => {
  const ctx = setupTest();
  const settled = buildTypedResult(ctx.registered, { result: { text: 'a'.repeat(199_989) } }, null);

  expect(settled.outcome).toBe('result');
});

test('it leaves the images of a result out of its size', () => {
  const ctx = setupTest();

  const settled = buildTypedResult(
    ctx.registered,
    {
      result: { text: 'a note' },
      images: [{ mediaType: 'image/png', bytes: new Uint8Array(400_000) }],
    },
    null,
  );

  expect(settled.outcome).toBe('result');
});

test('it refuses a result past the ceiling of a queued action, and keeps its action ID', async () => {
  const ctx = setupTest();

  const settled = await readQueuedResult(
    ctx.registered,
    {
      waitForOutcome: () =>
        Promise.resolve({ outcome: 'done', result: { text: 'a'.repeat(200_000) } }),
    },
    { actionID: 'action-9', timeoutMs: 0 },
  );

  expect(settled).toMatchObject({
    outcome: 'error',
    actionID: 'action-9',
    reply: { kind: 'text', text: expect.stringContaining('returned a result of 200,011') },
  });
});
