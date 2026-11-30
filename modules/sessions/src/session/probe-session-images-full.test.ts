import { expect, test } from 'bun:test';
import { writeRecords } from '@heynixie/log/records';
import { startTestTasks } from '../test-utils/start-test-tasks';
import { probeSessionImagesFull } from './probe-session-images-full';

async function setupTest() {
  const tasks = await startTestTasks();

  return {
    run: {
      context: tasks.context,
      defaultZone: 'Australia/Sydney',
      messaging: {
        directory: [],
        unlisted: [],
        hopLimit: 20,
        ownerName: 'the owner',
        agentName: null,
      },
      imageBudget: { bytes: 24 * 1024 * 1024, count: 100 },
    },
  };
}

test('it reads the session as full when the first message would take its images past the budget', async () => {
  const ctx = await setupTest();

  const inbox = await writeRecords(ctx.run.context.log, [
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: { images: [{ mediaType: 'image/png' }] },
      erasable: { text: 'One more shelf.' },
      attachments: [new Uint8Array(6).fill(1)],
    },
  ]);

  const isFull = await probeSessionImagesFull(ctx.run, {
    inbox,
    wake: { hop: 0, cause: { kind: 'owner' } },
    toldWaitNotices: new Set(),
    images: { bytes: 24 * 1024 * 1024 - 4, count: 1 },
  });

  expect(isFull).toBeTrue();
});

test('it reads the session as having room when the first message brings its images to the budget', async () => {
  const ctx = await setupTest();

  const inbox = await writeRecords(ctx.run.context.log, [
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: { images: [{ mediaType: 'image/png' }] },
      erasable: { text: 'One more shelf.' },
      attachments: [new Uint8Array(6).fill(1)],
    },
  ]);

  const isFull = await probeSessionImagesFull(ctx.run, {
    inbox,
    wake: { hop: 0, cause: { kind: 'owner' } },
    toldWaitNotices: new Set(),
    images: { bytes: 24 * 1024 * 1024 - 8, count: 1 },
  });

  expect(isFull).toBeFalse();
});

test('it reads the session as full when the first message would take its images past 100, however small', async () => {
  const ctx = await setupTest();

  const inbox = await writeRecords(ctx.run.context.log, [
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: { images: [{ mediaType: 'image/png' }] },
      erasable: { text: 'One more icon.' },
      attachments: [new Uint8Array(6).fill(1)],
    },
  ]);

  const isFull = await probeSessionImagesFull(ctx.run, {
    inbox,
    wake: { hop: 0, cause: { kind: 'owner' } },
    toldWaitNotices: new Set(),
    images: { bytes: 800, count: 100 },
  });

  expect(isFull).toBeTrue();
});

test('it reads the session as having room when the first message brings its images to 100', async () => {
  const ctx = await setupTest();

  const inbox = await writeRecords(ctx.run.context.log, [
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: { images: [{ mediaType: 'image/png' }] },
      erasable: { text: 'One more icon.' },
      attachments: [new Uint8Array(6).fill(1)],
    },
  ]);

  const isFull = await probeSessionImagesFull(ctx.run, {
    inbox,
    wake: { hop: 0, cause: { kind: 'owner' } },
    toldWaitNotices: new Set(),
    images: { bytes: 792, count: 99 },
  });

  expect(isFull).toBeFalse();
});

test('it reads a session past its budget as having room for a message with no images', async () => {
  const ctx = await setupTest();

  const inbox = await writeRecords(ctx.run.context.log, [
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      erasable: { text: 'Which one fits?' },
    },
  ]);

  const isFull = await probeSessionImagesFull(ctx.run, {
    inbox,
    wake: { hop: 0, cause: { kind: 'owner' } },
    toldWaitNotices: new Set(),
    images: { bytes: 25 * 1024 * 1024, count: 1 },
  });

  expect(isFull).toBeFalse();
});

test('it reads a session with no images as having room for any message', async () => {
  const ctx = await setupTest();

  const inbox = await writeRecords(ctx.run.context.log, [
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: { images: [{ mediaType: 'image/png' }] },
      erasable: { text: 'A large plan.' },
      attachments: [new Uint8Array(30).fill(1)],
    },
  ]);

  const isFull = await probeSessionImagesFull(ctx.run, {
    inbox,
    wake: { hop: 0, cause: { kind: 'owner' } },
    toldWaitNotices: new Set(),
    images: { bytes: 0, count: 0 },
  });

  expect(isFull).toBeFalse();
});

test('it reads the session as full when a silent fire comes before the first message that takes its images past 100', async () => {
  const ctx = await setupTest();

  const inbox = await writeRecords(ctx.run.context.log, [
    {
      kind: 'trigger.fired',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'water-the-tomatoes',
      payload: {
        definitionID: 'call-the-dentist',
        definitionHash: 'hash-1',
        source: 'at',
        dedupeKey: 'key-1',
        kind: 'at',
        scheduledFor: '2027-03-09T03:00:00.000Z',
        firedAt: '2027-03-09T03:00:00.000Z',
        isCatchUp: false,
        skipped: [],
        skippedCount: 0,
      },
    },
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: { images: [{ mediaType: 'image/png' }] },
      erasable: { text: 'One more icon.' },
      attachments: [new Uint8Array(6).fill(1)],
    },
  ]);

  const isFull = await probeSessionImagesFull(ctx.run, {
    inbox,
    wake: { hop: 0, cause: { kind: 'owner' } },
    toldWaitNotices: new Set(),
    images: { bytes: 800, count: 100 },
  });

  expect(isFull).toBeTrue();
});
