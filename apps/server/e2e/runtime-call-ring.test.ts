import { expect, test } from 'bun:test';
import { createTestClient, startE2ENixie } from '@heynixie/server/test-utils';
import type { ScriptedModelRequest } from '@heynixie/testing';
import { z } from 'zod';
import { isConversationTurn } from '../src/test-utils/is-conversation-turn';

type ScriptedBody = NonNullable<ScriptedModelRequest['body']>;

async function setupTest() {
  const nixie = await startE2ENixie({ voicePricePerMinute: 0.05 });

  const server = nixie.harness.start();

  const api = await createTestClient(server);

  // the conversation wakes on each of the call's records, each time with a turn of its own
  nixie.model.addReplies(
    ...Array.from({ length: 6 }, () => ({
      text: 'Noted.',
      when: (body: ScriptedBody) => isConversationTurn(body),
    })),
  );

  return {
    nixie,
    api,
    server,
    ring: async () => {
      const callID = await server.request('ringHarnessCall', null);

      return z.string().parse(callID);
    },
    countCallTurns: () =>
      nixie.model.requests.filter(
        (request) =>
          request.body !== undefined &&
          request.body !== null &&
          !isConversationTurn(request.body) &&
          (request.body.tools?.length ?? 0) > 0,
      ).length,
  };
}

test('it declines a ring, closes the task of the call, and asks the model for no turn of the call', async () => {
  const ctx = await setupTest();
  const callID = await ctx.ring();
  const started = await ctx.nixie.waitForRecord((record) => record.kind === 'call.started');

  const taskID = String(started.payload['taskID']);

  const declined = await ctx.api.client.calls.hangUp({
    callID,
    clientActionID: crypto.randomUUID(),
  });

  await ctx.nixie.waitForRecord(
    (record) => record.kind === 'task.closed' && record.thread === taskID,
  );

  // the conversation reads the end of the call, so every turn the call could cause has run
  await ctx.nixie.waitForRecord(
    (record) => record.kind === 'call.ended' && record.payload['endedBy'] === 'declined',
  );

  const listed = await ctx.api.client.tasks.list({});
  const records = await ctx.nixie.readRecords();

  expect({
    declined,
    callTaskStates: listed.tasks.filter((task) => task.runner === 'call').map((task) => task.state),
    closing: records.filter((record) => record.kind === 'call.closing'),
    callTurns: ctx.countCallTurns(),
  }).toStrictEqual({
    declined: { callID, state: 'ended', endedBy: 'declined' },
    callTaskStates: ['closed'],
    closing: [],
    callTurns: 0,
  });
});

test('it asks the model for no turn of the call while the call rings', async () => {
  const ctx = await setupTest();

  await ctx.ring();

  const started = await ctx.nixie.waitForRecord((record) => record.kind === 'call.started');

  const taskID = String(started.payload['taskID']);

  // the first step of the call's task waits for the answer, and starts no sandbox
  await ctx.nixie.waitForRecord(
    (record) => record.kind === 'task.step_committed' && record.stepKey === `${taskID}:1`,
  );

  const records = await ctx.nixie.readRecords();

  const sandboxes = records.filter(
    (record) =>
      record.kind === 'sandbox.created' && JSON.stringify(record.payload).includes(taskID),
  );

  expect([ctx.countCallTurns(), sandboxes]).toStrictEqual([0, []]);
});

test('it answers a ring, connects it for the answering device, and lets a new call start once it ends', async () => {
  const ctx = await setupTest();
  const callID = await ctx.ring();

  const answered = await ctx.api.client.calls.answer({
    callID,
    clientActionID: crypto.randomUUID(),
  });

  const connected = await ctx.api.client.calls.connect({ callID, sdpOffer: 'offer' });
  const live = await ctx.api.client.calls.get({ callID });

  await ctx.api.client.calls.hangUp({ callID, clientActionID: crypto.randomUUID() });

  const next = await ctx.api.client.calls.start({ clientActionID: crypto.randomUUID() });

  expect({ answered, connected, live, next: next.state }).toStrictEqual({
    answered: { callID, state: 'connecting' },
    connected: { sdpAnswer: 'fake-answer-1' },
    live: { callID, state: 'live', thread: expect.any(String), endedBy: null, reconnect: null },
    next: 'connecting',
  });
});

test('it keeps the do-not-disturb setting across a restart', async () => {
  const ctx = await setupTest();

  await ctx.api.client.calls.setDoNotDisturb({ on: true, clientActionID: crypto.randomUUID() });
  await ctx.server.kill();

  const second = ctx.nixie.harness.start();

  const api = await createTestClient(second, { token: ctx.api.token });
  const read = await api.client.calls.getDoNotDisturb();

  expect(read).toStrictEqual({ on: true });
});
