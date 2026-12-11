import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startE2ENixie, writeLoopGuestBundle } from '@heynixie/server/test-utils';

async function setupTest() {
  const directory = await mkdtemp(join(tmpdir(), 'nixie-loop-guest-'));

  onTestFinished(() => rm(directory, { recursive: true, force: true }));

  const bundle = await writeLoopGuestBundle(directory);
  const nixie = await startE2ENixie({ loopBundle: bundle.NIXIE_TEST_LOOP_BUNDLE });

  return { nixie };
}

test('it runs a turn with a tool call through the loop guest and the model API, and stores both answers', async () => {
  const ctx = await setupTest();

  const server = ctx.nixie.harness.start();

  await server.ready;

  ctx.nixie.model.addReplies(
    { toolUse: { name: 'time.now', input: {} } },
    { text: 'It is a fine morning for the beds.' },
  );

  await server.request('sendMessage', { thread: 'conversation', text: 'What time is it?' });

  await ctx.nixie.waitForRecord(
    (record) => record.kind === 'model.turn_ended' && record.thread === 'conversation',
  );

  const records = await ctx.nixie.readRecords();

  const conversation = records.filter(
    (record) =>
      record.thread === 'conversation' &&
      ['model.message', 'tool_called', 'model.turn_ended'].includes(record.kind),
  );

  const [, second] = ctx.nixie.model.requests;

  expect({
    records: conversation.map((record) => [record.kind, record.payload['calls'] ?? null]),
    paths: ctx.nixie.model.requests.map((request) => request.path),
    hasResult: JSON.stringify(second?.body?.messages).includes('tool_result'),
  }).toStrictEqual({
    records: [
      ['model.message', 1],
      ['tool_called', null],
      ['model.message', 0],
      ['model.turn_ended', null],
    ],
    paths: ['/v1/messages', '/v1/messages'],
    hasResult: true,
  });
});
