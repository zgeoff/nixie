import { expect, test } from 'bun:test';
import { createHostNixieProcedures, createHostTaskProcedures } from '@heynixie/api';
import { createRouterClient } from '@orpc/server';
import { startTestSpendAPI } from '../test-utils/start-test-spend-api';
import { createHostSpendProcedures } from './create-host-spend-procedures';
import { readSpendResumeRefusal } from './read-spend-resume-refusal';

async function setupTest() {
  const api = await startTestSpendAPI();

  return {
    ...api,
    client: createRouterClient(createHostSpendProcedures(api.spend)),
    nixie: createRouterClient(createHostNixieProcedures(api.context)),
    tasks: createRouterClient(createHostTaskProcedures(api.context)),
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

test('#readSpendResumeRefusal gives the error of the stop while the gateway does not answer', async () => {
  const ctx = await setupTest();

  ctx.spendGateway.readStatus.mockResolvedValue({ kind: 'unreachable', reason: 'no answer' });

  const refusal = await readSpendResumeRefusal(ctx.spend);

  expect(refusal).toMatchObject({
    code: 'SPEND_STOP_STANDS',
    status: 409,
    defined: true,
    message: expect.stringContaining('does not answer'),
  });
});

test('#readSpendResumeRefusal gives null when the stop does not stand', async () => {
  const ctx = await setupTest();
  const refusal = await readSpendResumeRefusal(ctx.spend);

  expect(refusal).toBeNull();
});

test('#nixie.resume is refused while the stop stands', async () => {
  const ctx = await setupTest();

  ctx.spendGateway.readStatus.mockResolvedValue({ kind: 'unreachable', reason: 'no answer' });

  const resume = ctx.nixie.resume();

  await Promise.allSettled([resume]);

  expect(resume).rejects.toMatchObject({ code: 'SPEND_STOP_STANDS' });
});

test('#tasks.resume is refused while the stop stands', async () => {
  const ctx = await setupTest();

  ctx.spendGateway.readStatus.mockResolvedValue({ kind: 'unreachable', reason: 'no answer' });

  const resume = ctx.tasks.resume({ taskID: 'task-a' });

  await Promise.allSettled([resume]);

  expect(resume).rejects.toMatchObject({ code: 'SPEND_STOP_STANDS' });
});
