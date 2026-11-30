import { expect, test } from 'bun:test';
import { createRouterClient } from '@orpc/server';
import { startTestSpendAPI } from '../test-utils/start-test-spend-api';
import { createHostSpendProcedures } from './create-host-spend-procedures';
import { readSpendResumeRefusal } from './read-spend-resume-refusal';

async function setupTest() {
  const api = await startTestSpendAPI();

  return {
    ...api,
    client: createRouterClient(createHostSpendProcedures(api.spend)),
  };
}

test('#spend.raise writes the host as the actor and answers the turns in force', async () => {
  const ctx = await setupTest();
  const raised = await ctx.client.raise({ turns: 9 });

  expect(raised).toStrictEqual({
    start: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/u),
    turns: 9,
  });
});

test('#readSpendResumeRefusal gives the message of the stop while the gateway does not answer', async () => {
  const ctx = await setupTest();

  ctx.spendGateway.readStatus.mockResolvedValue({ kind: 'unreachable', reason: 'no answer' });

  const message = await readSpendResumeRefusal(ctx.spend);

  expect(message).toStrictEqual(expect.stringContaining('does not answer'));
});

test('#readSpendResumeRefusal gives null when the stop does not stand', async () => {
  const ctx = await setupTest();
  const message = await readSpendResumeRefusal(ctx.spend);

  expect(message).toBeNull();
});
