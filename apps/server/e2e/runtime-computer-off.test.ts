import { expect, test } from 'bun:test';
import {
  collectOfferedToolNames,
  createTestClient,
  seedOpenHandover,
  seedOpenTakeover,
  sendClientMessage,
  startE2ENixie,
} from '@heynixie/server/test-utils';

async function setupTest() {
  // the manifest of this nixie holds neither the computer image nor the code image, so a start that
  // still needs one refuses
  const nixie = await startE2ENixie({ isComputerOff: true, isCodeOff: true });

  const server = nixie.harness.start();

  const api = await createTestClient(server);

  return { nixie, api };
}

test('it starts with no computer and no code image, and offers the model no computer or code tool', async () => {
  const ctx = await setupTest();

  ctx.nixie.model.addReplies({ text: 'Plum-reply-2RT7' });

  await sendClientMessage(ctx.api.client, { text: 'Quince-message-3KD8' }, 'Plum-reply-2RT7', {
    timeoutMs: 30_000,
  });

  const request = ctx.nixie.model.requests.find((entry) => entry.path === '/v1/messages');
  const tools = collectOfferedToolNames(request?.body ?? {});

  expect({
    hasConversationTool: tools.includes('mcp__nixie__task_start'),
    hasFileSend: tools.includes('mcp__nixie__file_send'),
    offered: tools.filter((name) => /computer|code_run/u.test(name)),
  }).toStrictEqual({ hasConversationTool: true, hasFileSend: true, offered: [] });
});

test('it reports neither the computer nor the code tool as a feature that is on', async () => {
  const ctx = await setupTest();
  const read = await ctx.api.client.nixie.read();

  expect(
    read.features.filter((feature) => feature === 'computer' || feature === 'code'),
  ).toStrictEqual([]);
});

test('it answers a procedure of the computer with FEATURE_OFF', async () => {
  const ctx = await setupTest();

  const handover = ctx.api.client.computer.readHandover();

  await expect(handover).rejects.toMatchObject({
    code: 'FEATURE_OFF',
    data: { feature: 'computer' },
  });
});

test('it leaves a take-over that was open when nixie stopped open, because no recovery of the computer runs', async () => {
  const nixie = await startE2ENixie({ isComputerOff: true, isCodeOff: true });

  await seedOpenTakeover(nixie);

  const server = nixie.harness.start();

  await server.ready;

  await server.sendStopSignal();

  const run = await server.waitForExit();

  expect(
    run.records.map((record) => record.kind).filter((kind) => kind.startsWith('computer.')),
  ).toStrictEqual(['computer.takeover_started']);
});

test('it leaves an ask for a take-over that expired while nixie was stopped open, because no recovery of the computer runs', async () => {
  const nixie = await startE2ENixie({ isComputerOff: true, isCodeOff: true });

  await seedOpenHandover(nixie);

  // an ask stands for 1 hour, so this one has expired by the time nixie starts
  await nixie.harness.advance(3_600_000);

  const server = nixie.harness.start();

  await server.ready;

  await server.sendStopSignal();

  const run = await server.waitForExit();

  expect(
    run.records.map((record) => record.kind).filter((kind) => kind.startsWith('computer.')),
  ).toStrictEqual(['computer.handover_asked']);
});
