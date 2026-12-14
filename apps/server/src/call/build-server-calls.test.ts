import { expect, test } from 'bun:test';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { buildFakeSpeechLayer } from '@heynixie/calls/test-utils';
import type { LogRecord } from '@heynixie/contract';
import { waitForCondition } from '@heynixie/testing';
import invariant from 'tiny-invariant';
import { createTestClient } from '../test-utils/create-test-client';
import { sendClientMessage } from '../test-utils/send-client-message';
import { startInProcessNixie } from '../test-utils/start-in-process-nixie';

test('it boots with a voice file that is not text and a voice credential that is missing, and answers SPEECH_UNAVAILABLE', async () => {
  const nixie = await startInProcessNixie({
    extraConfig: ['voice:', '  provider: grok-voice', '  credential: deployment:speech'],
    beforeStart: async (files) => {
      const root = join(dirname(files.dataDir), 'definitions');

      await mkdir(join(root, 'voice'));
      await writeFile(join(root, 'nixie.yaml'), 'format: 5\n');
      await writeFile(join(root, 'voice', 'voice.yaml'), 'voice: cedar\n');
      await writeFile(join(root, 'voice', 'lines.yaml'), new Uint8Array([0xff, 0xfe, 0x3a]));
    },
  });

  const api = await createTestClient(nixie);
  const skipped = await nixie.waitForLogEvent('definitions.voice_file_skipped');

  const refused = api.client.calls.start({ clientActionID: crypto.randomUUID() });

  await Promise.allSettled([refused]);

  expect(skipped).toMatchObject({ path: 'voice/lines.yaml' });
  expect(refused).rejects.toMatchObject({ code: 'SPEECH_UNAVAILABLE' });
});

test('it answers a call start with VOICE_PRICE_MISSING naming the file, once a speech layer is wired and the price is missing', async () => {
  const nixie = await startInProcessNixie({
    extraConfig: ['voice:', '  provider: grok-voice', '  credential: deployment:speech'],
    extraSecrets: ['connector_credentials:', '  speech: speech-key-a'],
    speech: buildFakeSpeechLayer(),
    beforeStart: async (files) => {
      const root = join(dirname(files.dataDir), 'definitions');

      await mkdir(join(root, 'voice'));
      await writeFile(join(root, 'nixie.yaml'), 'format: 5\n');
      await writeFile(join(root, 'voice', 'voice.yaml'), 'voice: cedar\n');
    },
  });

  const api = await createTestClient(nixie);

  const refused = api.client.calls.start({ clientActionID: crypto.randomUUID() });

  await Promise.allSettled([refused]);

  expect(refused).rejects.toMatchObject({
    code: 'VOICE_PRICE_MISSING',
    message: 'voice/voice.yaml in the definitions has no price_per_minute',
  });
});

async function setupTest() {
  const speech = buildFakeSpeechLayer();

  const nixie = await startInProcessNixie({
    extraConfig: ['voice:', '  provider: grok-voice', '  credential: deployment:speech'],
    extraSecrets: ['connector_credentials:', '  speech: speech-key-a'],
    extraRulesText: 'ask-write:\n  outcome: ask\n  tools: [memory.remember]\n',
    speech,
    beforeStart: async (files) => {
      const root = join(dirname(files.dataDir), 'definitions');

      await mkdir(join(root, 'voice'));
      await writeFile(join(root, 'nixie.yaml'), 'format: 5\n');

      await writeFile(
        join(root, 'voice', 'voice.yaml'),
        'provider: grok-voice\nmodel: grok-voice-3.0\nvoice: eve\nprice_per_minute: 0.05\n',
      );
    },
  });

  const api = await createTestClient(nixie);

  return {
    nixie,
    api,
    speech,
    startLiveCall: async () => {
      const started = await api.client.calls.start({ clientActionID: crypto.randomUUID() });

      await api.client.calls.connect({ callID: started.callID });

      return started.callID;
    },
    waitForConversationRecord: async (isWanted: (record: LogRecord) => boolean) => {
      const found: { record: LogRecord | null } = { record: null };

      await waitForCondition(async () => {
        const page = await api.client.conversation.read({ thread: 'conversation' });

        found.record = page.records.find((record) => isWanted(record)) ?? null;

        return found.record !== null;
      });

      invariant(found.record !== null, 'the record was found');

      return found.record;
    },
  };
}

test('it posts the summary of the call to the conversation as a report when the call ends', async () => {
  const ctx = await setupTest();

  ctx.nixie.guest.addKindReplies('worker', {
    text: 'The caller asked about their day, and I listed two things.',
  });

  const callID = await ctx.startLiveCall();

  ctx.speech.emit('fake-session-1', {
    kind: 'spoke',
    text: 'You have two things today.',
    heardChars: 26,
  });

  await ctx.api.client.calls.hangUp({ callID, clientActionID: crypto.randomUUID() });

  const read: { records: readonly LogRecord[] } = { records: [] };

  await waitForCondition(async () => {
    const page = await ctx.api.client.conversation.read({ thread: 'conversation' });

    read.records = page.records;

    return (
      read.records.some((record) => record.kind === 'task_message') &&
      JSON.stringify(read.records).includes('listed two things')
    );
  });

  expect(read.records.map((record) => record.kind)).toContain('task_message');
});

test('it marks no device onCall in device.list while the call is still connecting', async () => {
  const ctx = await setupTest();

  await ctx.api.client.calls.start({ clientActionID: crypto.randomUUID() });

  await waitForCondition(() =>
    ctx.nixie.guest.received.some(
      (received) => received.frame.type === 'turn' && received.owner === 'conversation',
    ),
  );

  ctx.nixie.guest.addReplies({ toolUse: { name: 'device.list', input: {} } }, { text: 'Listed.' });

  await sendClientMessage(ctx.api.client, { text: 'Which devices do I have?' }, 'Listed.');

  const listed = ctx.nixie.toolResults.findLast((result) => result.name === 'device.list');
  const devices: unknown = JSON.parse(listed?.result ?? '{}');

  expect(devices).toMatchObject({
    structuredContent: {
      devices: [expect.objectContaining({ name: 'laptop', onCall: false })],
    },
  });
});

test('it marks no device onCall in device.list once the call has ended', async () => {
  const ctx = await setupTest();
  const callID = await ctx.startLiveCall();

  await waitForCondition(() =>
    ctx.nixie.guest.received.some(
      (received) => received.frame.type === 'turn' && received.owner === 'conversation',
    ),
  );

  await ctx.api.client.calls.hangUp({ callID, clientActionID: crypto.randomUUID() });
  await ctx.waitForConversationRecord((record) => record.kind === 'call.ended');

  ctx.nixie.guest.addReplies({ toolUse: { name: 'device.list', input: {} } }, { text: 'Listed.' });

  await sendClientMessage(ctx.api.client, { text: 'Which devices do I have?' }, 'Listed.');

  const listed = ctx.nixie.toolResults.findLast((result) => result.name === 'device.list');
  const devices: unknown = JSON.parse(listed?.result ?? '{}');

  expect(devices).toMatchObject({
    structuredContent: {
      devices: [expect.objectContaining({ name: 'laptop', onCall: false })],
    },
  });
});

test('it reports a call whose task was stopped when the call ends, with a wake and no summary', async () => {
  const ctx = await setupTest();
  const callID = await ctx.startLiveCall();
  const listed = await ctx.api.client.tasks.list({});

  const taskID = listed.tasks.find((task) => task.runner === 'call')?.taskID ?? '';

  await ctx.api.client.tasks.stop({ taskID, clientActionID: crypto.randomUUID() });
  await ctx.api.client.calls.hangUp({ callID, clientActionID: crypto.randomUUID() });

  const report = await ctx.waitForConversationRecord(
    (record) => record.taskMessage?.from === taskID,
  );

  expect(report.taskMessage).toMatchObject({
    kind: 'report',
    text: `The call ${callID} ended with no summary. Its record is the thread of the task ${taskID}.`,
    woke: true,
  });
});

test('it wires the Grok Voice adapter when the voice credential is set, so a start reaches the price check', async () => {
  const nixie = await startInProcessNixie({
    extraConfig: ['voice:', '  provider: grok-voice', '  credential: deployment:speech'],
    extraSecrets: ['connector_credentials:', '  speech: speech-key-a'],
  });

  const api = await createTestClient(nixie);

  const refused = api.client.calls.start({ clientActionID: crypto.randomUUID() });

  await Promise.allSettled([refused]);

  expect(refused).rejects.toMatchObject({ code: 'VOICE_PRICE_MISSING' });
});

test('it leaves the proposal of the call thread pending and queues no action when the user says yes on a call', async () => {
  const ctx = await setupTest();
  const started = await ctx.api.client.calls.start({ clientActionID: crypto.randomUUID() });

  await ctx.api.client.calls.connect({ callID: started.callID });

  ctx.speech.emit('fake-session-1', {
    kind: 'heard',
    text: 'I keep bees.',
    startedAtMs: 0,
    endedAtMs: 600,
  });

  const read = () => ctx.api.client.conversation.read({ thread: started.thread });

  await waitForCondition(async () => {
    const page = await read();

    return page.records.some((entry) => entry.kind === 'owner_message');
  });

  const page = await read();

  const message = page.records.find((entry) => entry.kind === 'owner_message');

  invariant(message);

  ctx.speech.emit('fake-session-1', {
    kind: 'requests',
    responseID: 'query',
    requests: [
      {
        id: 'remember',
        name: 'memory.remember',
        arguments: JSON.stringify({
          text: 'The caller keeps bees.',
          gist: 'keeps bees',
          topic: 'allotment',
          eventIDs: [String(message.sequence)],
        }),
      },
    ],
  });

  await waitForCondition(() => ctx.speech.calls.some((entry) => entry.method === 'results'));

  ctx.speech.emit('fake-session-1', { kind: 'heard', text: 'yes', startedAtMs: 0, endedAtMs: 400 });

  ctx.speech.emit('fake-session-1', {
    kind: 'requests',
    responseID: 'check',
    requests: [{ id: 'log', name: 'log.read', arguments: '{"thread":"conversation"}' }],
  });

  await waitForCondition(
    () => ctx.speech.calls.filter((entry) => entry.method === 'results').length === 2,
  );

  const listed = await ctx.api.client.approvals.listItems();

  ctx.nixie.signalStop();

  const stopped = await ctx.nixie.waitForExit();

  expect(listed.items.map((item) => [item.proposal.thread, item.proposal.state])).toStrictEqual([
    [started.thread, 'pending'],
  ]);

  expect(
    stopped.records.filter(
      (record) => record.kind === 'action.queued' && record.thread === started.thread,
    ),
  ).toStrictEqual([]);
});
