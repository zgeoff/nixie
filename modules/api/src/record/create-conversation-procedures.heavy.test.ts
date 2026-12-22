import { expect, onTestFinished, test } from 'bun:test';
import { readErrorStatus } from '@heynixie/contract';
import { readRecords, writeRecords } from '@heynixie/log/records';
import { startMemoryStore } from '@heynixie/memory';
import { readOwnerAudio } from '@heynixie/tasks/inbox';
import { claimTask, createConversationTask, runTaskStep } from '@heynixie/tasks/task';
import { buildMP3Bytes } from '@heynixie/testing';
import { safe } from '@orpc/client';
import invariant from 'tiny-invariant';
import { buildSeeder } from '../test-utils/build-seeder';
import { buildTestClient } from '../test-utils/build-test-client';
import { buildTestErasureRunner } from '../test-utils/build-test-erasure-runner';
import { createDeviceSession } from '../test-utils/create-device-session';
import { destroyTestMoment } from '../test-utils/destroy-test-moment';
import { startTestAPI } from '../test-utils/start-test-api';
import { defaultAPISettings } from '../utils/default-api-settings';

async function setupTest() {
  const api = await startTestAPI(defaultAPISettings, { features: ['listen'] });

  const memory = await startMemoryStore({
    log: api.context.log,
    definitions: () => ({ snapshotHash: 'sha256:test' }),
    erasure: buildTestErasureRunner(api.context.log),
    clock: api.clock,
    ownerName: 'the owner',
  });

  onTestFinished(() => memory.stop());

  api.setMemory(memory);

  return { ...api, memory };
}

test('#conversation.retry makes the turn that failed claimable at once', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const laptop = await createDeviceSession(ctx.context, 'laptop');

  const laptopClient = buildTestClient(ctx.url, laptop.token);

  await laptopClient.conversation.send({
    clientMessageId: '0b9d8f0e-6f1c-4d2a-9b7e-3c5a1d2e4f60',
    thread: 'conversation',
    text: 'What is on today?',
    spans: [],
  });

  const failed = await claimTask(ctx.context, { holder: 'step-runner', leaseMs: 60_000 });

  invariant(failed);

  await runTaskStep(ctx.context, failed, {
    runStep: () => Promise.reject(new Error('the provider is overloaded')),
    leaseMs: 60_000,
    logger: () => {},
    maxStepErrors: 3,
    retryDelayMs: 30_000,
    maxRetryDelayMs: 300_000,
  });

  const retried = await laptopClient.conversation.retry({
    clientActionID: '5f2c7a14-8e3b-4c9d-a1f0-6b2e9d3c7a85',
  });

  const next = await claimTask(ctx.context, { holder: 'step-runner', leaseMs: 60_000 });

  expect({ retried, taskID: next?.lease.workID }).toStrictEqual({
    retried: { retriedAt: new Date(1_000_000) },
    taskID: 'conversation',
  });
});

test('#conversation.retry answers a repeat of the same action with its first answer', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const laptop = await createDeviceSession(ctx.context, 'laptop');

  const laptopClient = buildTestClient(ctx.url, laptop.token);

  await laptopClient.conversation.send({
    clientMessageId: '0b9d8f0e-6f1c-4d2a-9b7e-3c5a1d2e4f60',
    thread: 'conversation',
    text: 'What is on today?',
    spans: [],
  });

  const failed = await claimTask(ctx.context, { holder: 'step-runner', leaseMs: 60_000 });

  invariant(failed);

  await runTaskStep(ctx.context, failed, {
    runStep: () => Promise.reject(new Error('the provider is overloaded')),
    leaseMs: 60_000,
    logger: () => {},
    maxStepErrors: 3,
    retryDelayMs: 30_000,
    maxRetryDelayMs: 300_000,
  });

  const first = await laptopClient.conversation.retry({
    clientActionID: '5f2c7a14-8e3b-4c9d-a1f0-6b2e9d3c7a85',
  });

  ctx.clock.advance(60_000);

  const repeat = await laptopClient.conversation.retry({
    clientActionID: '5f2c7a14-8e3b-4c9d-a1f0-6b2e9d3c7a85',
  });

  expect(repeat).toStrictEqual(first);
});

test.each([
  ['NOTHING_TO_RETRY', 'whose last turn did not fail', async () => {}],
  [
    'CLIENT_ACTION_ID_REUSED',
    'with an action ID that a forget used',
    async (client: ReturnType<typeof buildTestClient>) => {
      const sent = await client.conversation.send({
        clientMessageId: '0b9d8f0e-6f1c-4d2a-9b7e-3c5a1d2e4f60',
        thread: 'conversation',
        text: 'Is the pool heated?',
        spans: [],
      });

      await client.conversation.forget({
        clientActionID: '5f2c7a14-8e3b-4c9d-a1f0-6b2e9d3c7a85',
        sequence: sent.sequence,
        thread: 'conversation',
      });
    },
  ],
  [
    'UNAUTHORIZED',
    'from a session that was revoked',
    async (client: ReturnType<typeof buildTestClient>, sessionID: string) => {
      await client.sessions.revoke({
        clientActionID: '0b9d8f0e-6f1c-4d2a-9b7e-3c5a1d2e4f60',
        sessionID,
      });
    },
  ],
] as const)(
  '#conversation.retry answers %s to a retry %s, and revives nothing',
  async (code, _, seed) => {
    const ctx = await setupTest();

    await createConversationTask(ctx.context);

    const laptop = await createDeviceSession(ctx.context, 'laptop');

    const laptopClient = buildTestClient(ctx.url, laptop.token);

    await seed(laptopClient, laptop.sessionID);

    const settled = await Promise.allSettled([
      laptopClient.conversation.retry({ clientActionID: '5f2c7a14-8e3b-4c9d-a1f0-6b2e9d3c7a85' }),
    ]);

    expect(settled).toMatchObject([{ status: 'rejected', reason: { code } }]);

    const revivals = await readRecords(ctx.context.log, {
      afterSequence: 0,
      kinds: ['task.revived'],
    });

    expect(revivals).toStrictEqual([]);
  },
);

test('#conversation.previewForget counts the live moments that hold the record and lists the items that quote it', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const laptop = await createDeviceSession(ctx.context, 'laptop');

  const client = buildTestClient(ctx.url, laptop.token);

  const sent = await client.conversation.send({
    clientMessageId: '0b9d8f0e-6f1c-4d2a-9b7e-3c5a1d2e4f60',
    thread: 'conversation',
    text: 'The cat learned the flap today',
    spans: [],
  });

  const later = await client.conversation.send({
    clientMessageId: '5f2c7a14-8e3b-4c9d-a1f0-6b2e9d3c7a85',
    thread: 'conversation',
    text: 'Then it went out',
    spans: [],
  });

  const keep = (title: string, firstSequence: number, lastSequence: number) =>
    ctx.memory.moments.keep({
      caller: { kind: 'owner' },
      thread: 'conversation',
      firstSequence,
      lastSequence,
      title,
    });

  await keep('The cat flap', sent.sequence, later.sequence);
  await keep('The first night', sent.sequence, sent.sequence);
  await keep('Later on', later.sequence, later.sequence);

  const destroyed = await keep('Gone', sent.sequence, sent.sequence);

  invariant(destroyed.status === 'written');

  await destroyTestMoment(ctx.memory.moments, { momentID: destroyed.momentID, version: 1 });

  const quoting = await ctx.memory.remember({
    text: 'The cat uses the flap',
    evidence: { recordSequence: sent.sequence, start: 0, end: 7 },
    evidenceQuote: 'The cat',
    provenance: { origin: 'owner', source: 'owner', taskID: null, proposalID: null, checks: null },
  });

  await ctx.memory.remember({
    text: 'The cat goes out at night',
    evidence: { recordSequence: later.sequence, start: 0, end: 4 },
    evidenceQuote: 'Then',
    provenance: { origin: 'owner', source: 'owner', taskID: null, proposalID: null, checks: null },
  });

  const preview = await client.conversation.previewForget({
    thread: 'conversation',
    sequence: sent.sequence,
  });

  expect(preview).toStrictEqual({
    momentCount: 2,
    memoryItems: [{ itemID: quoting.itemID, text: 'The cat uses the flap' }],
    notes: [],
  });
});

test('#conversation.previewForget refuses an unknown sequence', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const laptop = await createDeviceSession(ctx.context, 'laptop');

  const client = buildTestClient(ctx.url, laptop.token);
  const refused = client.conversation.previewForget({ thread: 'conversation', sequence: 9999 });

  await refused.catch(() => {});

  await expect(refused).rejects.toMatchObject({ code: 'RECORD_NOT_FOUND' });
});

test('#conversation.previewForget refuses a record of another thread', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const laptop = await createDeviceSession(ctx.context, 'laptop');

  const client = buildTestClient(ctx.url, laptop.token);

  const [written] = await writeRecords(ctx.context.log, [
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'other-thread',
      erasable: { text: 'Is the pool heated?' },
    },
  ]);

  invariant(written);

  const refused = client.conversation.previewForget({
    thread: 'conversation',
    sequence: written.sequence,
  });

  await refused.catch(() => {});

  await expect(refused).rejects.toMatchObject({ code: 'RECORD_NOT_FOUND' });
});

test('#conversation.previewForget refuses a record of a kind that cannot be forgotten', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const laptop = await createDeviceSession(ctx.context, 'laptop');

  const client = buildTestClient(ctx.url, laptop.token);

  const [written] = await writeRecords(ctx.context.log, [
    {
      kind: 'task.revived',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: { taskID: 'conversation' },
    },
  ]);

  invariant(written);

  const refused = client.conversation.previewForget({
    thread: 'conversation',
    sequence: written.sequence,
  });

  await refused.catch(() => {});

  await expect(refused).rejects.toMatchObject({ code: 'RECORD_NOT_FOUND' });
});

test('#conversation.forget answers with the backup as off when backups are off', async () => {
  const api = await startTestAPI({ ...defaultAPISettings, isBackupEnabled: false });

  await createConversationTask(api.context);

  const laptop = await createDeviceSession(api.context, 'laptop');

  const client = buildTestClient(api.url, laptop.token);

  const [result] = await writeRecords(api.context.log, [
    {
      kind: 'tool_result',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      erasable: { page: 'The locker code is 2291.' },
    },
  ]);

  invariant(result);

  const forgotten = await client.conversation.forget({
    clientActionID: '5f2c7a14-8e3b-4c9d-a1f0-6b2e9d3c7a85',
    thread: 'conversation',
    sequence: result.sequence,
  });

  expect(forgotten).toStrictEqual({
    forgottenAt: expect.toBeValidDate(),
    backup: { state: 'off' },
  });
});

test('#conversation.forget refuses a queued action that has not run with ACTION_NOT_FINISHED', async () => {
  const api = await startTestAPI();

  const seed = buildSeeder(api);

  const laptop = await createDeviceSession(api.context, 'laptop');

  const client = buildTestClient(api.url, laptop.token);

  const step = await seed.conversationStep();
  const action = await seed.action({ step: step.claim });

  const refused = client.conversation.forget({
    clientActionID: '5f2c7a14-8e3b-4c9d-a1f0-6b2e9d3c7a85',
    thread: 'conversation',
    sequence: action.queued_sequence,
  });

  await refused.catch(() => {});

  await expect(refused).rejects.toMatchObject({ code: 'ACTION_NOT_FINISHED' });
});

test('#conversation.send keeps a photo without adding a caption or spans', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const tablet = await createDeviceSession(ctx.context, 'tablet');

  const client = buildTestClient(ctx.url, tablet.token);

  const photo = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], 'pier.jpg');

  const sent = await client.conversation.send({
    clientMessageId: '94b0e506-9f8b-4bba-8b8d-2f048afe83b8',
    thread: 'conversation',
    text: '',
    spans: [],
    images: [photo],
  });

  const page = await client.conversation.read({ thread: 'conversation' });

  expect(page.records.find((record) => record.sequence === sent.sequence)?.message).toStrictEqual({
    clientMessageId: '94b0e506-9f8b-4bba-8b8d-2f048afe83b8',
    images: [{ mediaType: 'image/jpeg' }],
    spans: [],
    text: '',
  });
});

test('#conversation.send stores an MP3 under the message, and the thread lists its type, length and name', async () => {
  const song = new File([buildMP3Bytes(214)], 'song.mp3', { type: 'audio/mpeg' });

  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const laptop = await createDeviceSession(ctx.context, 'laptop');

  const client = buildTestClient(ctx.url, laptop.token);

  const sent = await client.conversation.send({
    clientMessageId: '0b9d8f0e-6f1c-4d2a-9b7e-3c5a1d2e4f60',
    thread: 'conversation',
    text: 'What does the vocal do?',
    spans: [],
    audio: [song],
  });

  const page = await client.conversation.read({ thread: 'conversation' });

  expect(page.records.find((record) => record.sequence === sent.sequence)?.message).toStrictEqual({
    clientMessageId: '0b9d8f0e-6f1c-4d2a-9b7e-3c5a1d2e4f60',
    audio: [{ mediaType: 'audio/mpeg', bytes: song.size, durationSeconds: 214, name: 'song.mp3' }],
    spans: [{ start: 0, end: 23, source: 'typed' }],
    text: 'What does the vocal do?',
  });
});

test('#conversation.send keeps the bytes of the audio file readable on the thread', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const laptop = await createDeviceSession(ctx.context, 'laptop');

  const client = buildTestClient(ctx.url, laptop.token);

  const sent = await client.conversation.send({
    clientMessageId: '0b9d8f0e-6f1c-4d2a-9b7e-3c5a1d2e4f60',
    thread: 'conversation',
    text: 'Listen.',
    spans: [],
    audio: [new File([buildMP3Bytes(30)], 'song.mp3', { type: 'audio/mpeg' })],
  });

  const stored = await readOwnerAudio(ctx.context.log, {
    sequence: sent.sequence,
    position: 0,
  });

  expect(stored).toStrictEqual({
    mediaType: 'audio/mpeg',
    durationSeconds: 30,
    bytes: buildMP3Bytes(30),
  });
});

test('#conversation.send stores the audio file after the images of the same message', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const laptop = await createDeviceSession(ctx.context, 'laptop');

  const client = buildTestClient(ctx.url, laptop.token);

  const sent = await client.conversation.send({
    clientMessageId: '0b9d8f0e-6f1c-4d2a-9b7e-3c5a1d2e4f60',
    thread: 'conversation',
    text: 'A cover and its song.',
    spans: [],
    images: [new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], 'cover.jpg')],
    audio: [new File([buildMP3Bytes(30)], 'song.mp3', { type: 'audio/mpeg' })],
  });

  const stored = await readOwnerAudio(ctx.context.log, {
    sequence: sent.sequence,
    position: 0,
  });

  expect(stored?.bytes).toStrictEqual(buildMP3Bytes(30));
});

test('#conversation.send reads the type from the bytes, whatever type the client claims', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const laptop = await createDeviceSession(ctx.context, 'laptop');

  const client = buildTestClient(ctx.url, laptop.token);

  const sent = await client.conversation.send({
    clientMessageId: '0b9d8f0e-6f1c-4d2a-9b7e-3c5a1d2e4f60',
    thread: 'conversation',
    text: 'Listen.',
    spans: [],
    audio: [new File([buildMP3Bytes(30)], 'memo.wav', { type: 'audio/wav' })],
  });

  const page = await client.conversation.read({ thread: 'conversation' });

  expect(
    page.records.find((record) => record.sequence === sent.sequence)?.message?.audio?.[0],
  ).toMatchObject({ mediaType: 'audio/mpeg' });
});

test('#conversation.send answers a repeat of the same message and audio as a duplicate', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const laptop = await createDeviceSession(ctx.context, 'laptop');

  const client = buildTestClient(ctx.url, laptop.token);

  const input = {
    clientMessageId: '0b9d8f0e-6f1c-4d2a-9b7e-3c5a1d2e4f60',
    thread: 'conversation',
    text: 'Listen.',
    spans: [],
  };

  const first = await client.conversation.send({
    ...input,
    audio: [new File([buildMP3Bytes(30)], 'song.mp3', { type: 'audio/mpeg' })],
  });

  const again = await client.conversation.send({
    ...input,
    audio: [new File([buildMP3Bytes(30)], 'song.mp3', { type: 'audio/mpeg' })],
  });

  expect(again).toStrictEqual({ duplicate: true, sequence: first.sequence });
});

test.each([
  [
    'a second file',
    [
      new File([buildMP3Bytes(10)], 'song.mp3', { type: 'audio/mpeg' }),
      new File([buildMP3Bytes(10)], 'song.mp3', { type: 'audio/mpeg' }),
    ],
    { reason: 'too_many', position: null },
  ],
  [
    'a file over 50 MB',
    [new File([new Uint8Array(50 * 1024 * 1024 + 1)], 'big.mp3')],
    { reason: 'too_large', position: 0 },
  ],
  [
    'a file over 20 minutes',
    [new File([buildMP3Bytes(20 * 60 + 30)], 'song.mp3', { type: 'audio/mpeg' })],
    { reason: 'too_long', position: 0 },
  ],
  [
    'a file that is no audio',
    [new File(['words '.repeat(100)], 'notes.mp3', { type: 'audio/mpeg' })],
    { reason: 'unsupported_type', position: 0 },
  ],
])(
  '#conversation.send refuses %s with a typed error, and writes no message',
  async (_name, audio, data) => {
    const ctx = await setupTest();

    await createConversationTask(ctx.context);

    const laptop = await createDeviceSession(ctx.context, 'laptop');

    const client = buildTestClient(ctx.url, laptop.token);

    const result = await safe(
      client.conversation.send({
        clientMessageId: '0b9d8f0e-6f1c-4d2a-9b7e-3c5a1d2e4f60',
        thread: 'conversation',
        text: 'Listen.',
        spans: [],
        audio,
      }),
    );

    const records = await readRecords(ctx.context.log, { afterSequence: 0 });

    expect({
      error: result.error,
      status: readErrorStatus(result.error),
      written: records.map((read) => read.record.kind).includes('owner_message'),
    }).toStrictEqual({
      error: expect.objectContaining({ code: 'AUDIO_REFUSED', data }),
      status: 422,
      written: false,
    });
  },
);

test('#conversation.send refuses audio when the listen feature is off', async () => {
  const api = await startTestAPI(defaultAPISettings);

  await createConversationTask(api.context);

  const laptop = await createDeviceSession(api.context, 'laptop');

  const client = buildTestClient(api.url, laptop.token);

  const song = new File([buildMP3Bytes(10)], 'song.mp3', { type: 'audio/mpeg' });

  const result = await safe(
    client.conversation.send({
      clientMessageId: '0b9d8f0e-6f1c-4d2a-9b7e-3c5a1d2e4f60',
      thread: 'conversation',
      text: 'Listen.',
      spans: [],
      audio: [song],
    }),
  );

  expect(result.error).toMatchObject({
    code: 'AUDIO_REFUSED',
    data: { reason: 'unsupported_type', position: 0 },
  });
});
