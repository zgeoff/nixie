import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import { createTempDir } from '@zgeoff/testing/fs';
import { createFaultNixie } from '../src/test-utils/recover/create-fault-nixie.ts';
import { readAnsweredTurn } from '../src/test-utils/recover/read-answered-turn.ts';
import { startTurnModel } from '../src/test-utils/recover/start-turn-model.ts';

async function setupTest() {
  const folder = createTempDir('stop-turn').path;

  const model = await startTurnModel(
    folder,
    { name: 'notebook_write', input: { title: 'Ferns', body: 'Water on Mondays.' } },
    'The note is written.',
  );

  return { model, nixie: await createFaultNixie(folder, model.env) };
}

test('it takes no request once SIGTERM arrives, keeps the answer the model is giving, and exits 0', async () => {
  const ctx = await setupTest();

  const held = ctx.model.holdLastAnswer();

  await using first = await ctx.nixie.start(null);

  const token = await ctx.nixie.enrol(first);

  await ctx.nixie
    .connect(first, token)
    .act('conversation.create-thread', { message: 'Note the ferns.' });

  await held.arrived;

  // The model's guest is a process of this host here, so a signal to the group would end it too. In a
  // deployment it runs in a sandbox, which hears nothing.
  process.kill(first.pid, 'SIGTERM');

  const refused = await waitFor(async () => {
    const answer = await fetch(`${first.url}/rpc/operations/list`, { method: 'POST' });

    expect(answer.status).toBe(503);

    return answer.status;
  });

  held.release();

  await first.waitForLine(/"event":"nixie\.stopped"/u);

  const exitCode = await first.stop();

  await using second = await ctx.nixie.start(null);

  const turn = await readAnsweredTurn(ctx.nixie.connect(second, token));

  // The second nixie asks the model for nothing, because the first kept the answer.
  expect({ refused, exitCode, ...turn, requests: ctx.model.requests.length }).toStrictEqual({
    refused: 503,
    exitCode: 0,
    texts: ['Note the ferns.', 'The note is written.'],
    toolUses: ['done'],
    requests: 2,
  });
});
