import { expect, test } from 'bun:test';
import { writeRecords } from '@heynixie/log/records';
import { readStartedTaskIDs } from '@heynixie/tasks/task';
import { startTestTasks } from '../test-utils/start-test-tasks';
import { readSessionMarks } from './read-session-marks';

async function setupTest() {
  return { tasks: await startTestTasks() };
}

test('it reads no earlier core and no invalidation before the first turn', async () => {
  const ctx = await setupTest();
  const marks = await readSessionMarks(ctx.tasks.context, 'conversation');

  expect(marks).toStrictEqual({
    previousCore: null,
    isInvalidated: false,
    invalidatedThrough: 0,
    hasOpening: false,
    isBriefUnmarked: false,
    openedPersonaHash: null,
    sessionKey: null,
    lastContext: null,
    isSummarized: false,
    compactionFailures: 0,
    images: { bytes: 0, count: 0 },
    isTurnCut: false,
    skillsSeen: [],
  });
});

test.each([
  {
    name: 'an interrupted turn',
    payload: { stopReason: 'tool_use', isInterrupted: true },
    isTurnCut: true,
  },
  {
    name: 'a turn that the call guard stopped',
    payload: { stopReason: 'tool_use' },
    isTurnCut: false,
  },
  { name: 'a finished turn', payload: { stopReason: 'end_turn' }, isTurnCut: false },
])('it reads $name as cut: $isTurnCut', async (row) => {
  const ctx = await setupTest();

  await writeRecords(ctx.tasks.context.log, [
    {
      kind: 'model.turn_ended',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: row.payload,
    },
  ]);

  const marks = await readSessionMarks(ctx.tasks.context, 'conversation');

  expect(marks.isTurnCut).toBe(row.isTurnCut);
});

test('it reads the images the session held after the last turn', async () => {
  const ctx = await setupTest();

  await writeRecords(ctx.tasks.context.log, [
    {
      kind: 'model.turn_ended',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: { sessionImageBytes: 4_200_000, sessionImageCount: 7 },
    },
  ]);

  const marks = await readSessionMarks(ctx.tasks.context, 'conversation');

  expect(marks.images).toStrictEqual({ bytes: 4_200_000, count: 7 });
});

test('it reads a session whose turn recorded its image bytes and no count as holding 100 images', async () => {
  const ctx = await setupTest();

  await writeRecords(ctx.tasks.context.log, [
    {
      kind: 'model.turn_ended',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: { sessionImageBytes: 4_200_000 },
    },
  ]);

  const marks = await readSessionMarks(ctx.tasks.context, 'conversation');

  expect(marks.images).toStrictEqual({ bytes: 4_200_000, count: 100 });
});

test('it reads no images from a turn that recorded no image bytes and no count of them', async () => {
  const ctx = await setupTest();

  await writeRecords(ctx.tasks.context.log, [
    {
      kind: 'model.turn_ended',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: { sessionImageBytes: 0 },
    },
  ]);

  const marks = await readSessionMarks(ctx.tasks.context, 'conversation');

  expect(marks.images).toStrictEqual({ bytes: 0, count: 0 });
});

test('it reads no images from a turn that recorded none', async () => {
  const ctx = await setupTest();

  await writeRecords(ctx.tasks.context.log, [
    {
      kind: 'model.turn_ended',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: { contextSize: 120_000, contextWindow: 200_000 },
    },
  ]);

  const marks = await readSessionMarks(ctx.tasks.context, 'conversation');

  expect(marks.images).toStrictEqual({ bytes: 0, count: 0 });
});

test('it reads the context the last turn ended with and its window', async () => {
  const ctx = await setupTest();

  await writeRecords(ctx.tasks.context.log, [
    {
      kind: 'model.turn_ended',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: { contextSize: 120_000, contextWindow: 200_000 },
    },
    {
      kind: 'model.turn_ended',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: { contextSize: 165_000, contextWindow: 200_000 },
    },
  ]);

  const marks = await readSessionMarks(ctx.tasks.context, 'conversation');

  expect(marks.lastContext).toStrictEqual({ size: 165_000, window: 200_000 });
});

test('it reads the session as summarized when a summary committed after the last opening', async () => {
  const ctx = await setupTest();

  await writeRecords(ctx.tasks.context.log, [
    {
      kind: 'model.session_opened',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
    },
    {
      kind: 'model.session_summarized',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: { throughSequence: 1 },
      erasable: { text: 'Open threads: the gauge report.' },
    },
  ]);

  const marks = await readSessionMarks(ctx.tasks.context, 'conversation');

  expect(marks.isSummarized).toBe(true);
});

test('it reads the session as not summarized once a session opened from the summary', async () => {
  const ctx = await setupTest();

  await writeRecords(ctx.tasks.context.log, [
    {
      kind: 'model.session_summarized',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: { throughSequence: 0 },
      erasable: { text: 'Open threads: the gauge report.' },
    },
    {
      kind: 'model.session_opened',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
    },
  ]);

  const marks = await readSessionMarks(ctx.tasks.context, 'conversation');

  expect(marks.isSummarized).toBe(false);
});

test('it counts the compactions that failed in a row from the newest failure', async () => {
  const ctx = await setupTest();

  await writeRecords(ctx.tasks.context.log, [
    {
      kind: 'model.session_opened',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
    },
    {
      kind: 'model.compaction_failed',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: { trigger: 'threshold', failures: 2 },
    },
  ]);

  const marks = await readSessionMarks(ctx.tasks.context, 'conversation');

  expect(marks.compactionFailures).toBe(2);
});

test('it counts no failure in a row once a summary committed after the last failure', async () => {
  const ctx = await setupTest();

  await writeRecords(ctx.tasks.context.log, [
    {
      kind: 'model.compaction_failed',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: { trigger: 'threshold', failures: 1 },
    },
    {
      kind: 'model.session_summarized',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: { throughSequence: 0 },
      erasable: { text: 'Open threads: the gauge report.' },
    },
  ]);

  const marks = await readSessionMarks(ctx.tasks.context, 'conversation');

  expect(marks.compactionFailures).toBe(0);
});

test('it reads that a session opened with an opening record', async () => {
  const ctx = await setupTest();

  await writeRecords(ctx.tasks.context.log, [
    {
      kind: 'model.session_opened',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
    },
  ]);

  const marks = await readSessionMarks(ctx.tasks.context, 'conversation');

  expect(marks.hasOpening).toBe(true);
});

test('it reads a session that an older CLI compacted after its opening as lacking its opening', async () => {
  const ctx = await setupTest();

  await writeRecords(ctx.tasks.context.log, [
    {
      kind: 'model.session_opened',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
    },
    {
      kind: 'model.compacted',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: { trigger: 'auto', preTokens: 180_000, postTokens: 24_000 },
    },
  ]);

  const marks = await readSessionMarks(ctx.tasks.context, 'conversation');

  expect(marks.hasOpening).toBe(false);
});

test('it reads a session that opened after an older CLI compaction as holding its opening', async () => {
  const ctx = await setupTest();

  await writeRecords(ctx.tasks.context.log, [
    {
      kind: 'model.compacted',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: { trigger: 'auto', preTokens: 180_000, postTokens: 24_000 },
    },
    {
      kind: 'model.session_opened',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
    },
  ]);

  const marks = await readSessionMarks(ctx.tasks.context, 'conversation');

  expect(marks.hasOpening).toBe(true);
});

test('it reads the pinned core the last turn ran with', async () => {
  const ctx = await setupTest();

  await writeRecords(ctx.tasks.context.log, [
    {
      kind: 'model.turn_ended',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: { pinnedCore: [{ itemID: '0b4f4c8e-3d0a-4c39-9a51-6f1f1f2b8c01', version: 1 }] },
    },
    {
      kind: 'model.turn_ended',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: { pinnedCore: [{ itemID: '0b4f4c8e-3d0a-4c39-9a51-6f1f1f2b8c01', version: 2 }] },
    },
  ]);

  const marks = await readSessionMarks(ctx.tasks.context, 'conversation');

  expect(marks.previousCore).toStrictEqual([
    { itemID: '0b4f4c8e-3d0a-4c39-9a51-6f1f1f2b8c01', version: 2 },
  ]);
});

test('it reads an empty core from a turn recorded before the core reached the prompt', async () => {
  const ctx = await setupTest();

  await writeRecords(ctx.tasks.context.log, [
    {
      kind: 'model.turn_ended',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: { turns: 1 },
    },
  ]);

  const marks = await readSessionMarks(ctx.tasks.context, 'conversation');

  expect(marks.previousCore).toStrictEqual([]);
});

test('it reads the session as invalidated when a forget invalidated it after the last turn', async () => {
  const ctx = await setupTest();

  await writeRecords(ctx.tasks.context.log, [
    {
      kind: 'model.turn_ended',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
    },
    {
      kind: 'model.session_invalidated',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: { itemID: '0b4f4c8e-3d0a-4c39-9a51-6f1f1f2b8c01' },
    },
  ]);

  const marks = await readSessionMarks(ctx.tasks.context, 'conversation');

  expect(marks.isInvalidated).toBe(true);
});

test('it reads the session as valid once a turn that saw the invalidation ended', async () => {
  const ctx = await setupTest();

  await writeRecords(ctx.tasks.context.log, [
    {
      kind: 'model.session_invalidated',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: { itemID: '0b4f4c8e-3d0a-4c39-9a51-6f1f1f2b8c01' },
    },
    {
      kind: 'model.turn_ended',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: { invalidatedThrough: 1 },
    },
  ]);

  const marks = await readSessionMarks(ctx.tasks.context, 'conversation');

  expect(marks).toMatchObject({ isInvalidated: false, invalidatedThrough: 1 });
});

test('it keeps the session invalidated when a turn that began before the invalidation commits after it', async () => {
  const ctx = await setupTest();

  await writeRecords(ctx.tasks.context.log, [
    {
      kind: 'model.session_invalidated',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: { itemID: '0b4f4c8e-3d0a-4c39-9a51-6f1f1f2b8c01' },
    },
    {
      kind: 'model.turn_ended',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: { invalidatedThrough: 0 },
    },
  ]);

  const marks = await readSessionMarks(ctx.tasks.context, 'conversation');

  expect(marks.isInvalidated).toBe(true);
});

test('it reads the session as valid after the invalidation when the last turn kept no mark', async () => {
  const ctx = await setupTest();

  await writeRecords(ctx.tasks.context.log, [
    {
      kind: 'model.session_invalidated',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: { itemID: '0b4f4c8e-3d0a-4c39-9a51-6f1f1f2b8c01' },
    },
    {
      kind: 'model.turn_ended',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
    },
  ]);

  const marks = await readSessionMarks(ctx.tasks.context, 'conversation');

  expect(marks.isInvalidated).toBe(false);
});

test('it reads the persona hash the newest session opened under', async () => {
  const ctx = await setupTest();

  await writeRecords(ctx.tasks.context.log, [
    {
      kind: 'model.session_opened',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: { kind: 'first', personaHash: 'sha256:persona-calm' },
    },
    {
      kind: 'model.session_opened',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: { kind: 'rebuild', personaHash: 'sha256:persona-cheerful' },
    },
  ]);

  const marks = await readSessionMarks(ctx.tasks.context, 'conversation');

  expect(marks.openedPersonaHash).toBe('sha256:persona-cheerful');
});

test('it reads the key the newest session opened with', async () => {
  const ctx = await setupTest();

  await writeRecords(ctx.tasks.context.log, [
    {
      kind: 'model.session_opened',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: { kind: 'first', sessionKey: '00000000-0000-4000-8000-000000000001' },
    },
    {
      kind: 'model.session_opened',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: { kind: 'compaction', sessionKey: '00000000-0000-4000-8000-000000000002' },
    },
  ]);

  const marks = await readSessionMarks(ctx.tasks.context, 'conversation');

  expect(marks.sessionKey).toBe('00000000-0000-4000-8000-000000000002');
});

test('it keys an opening recorded before openings kept a key by its sequence', async () => {
  const ctx = await setupTest();

  const [opened] = await writeRecords(ctx.tasks.context.log, [
    {
      kind: 'model.session_opened',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: { kind: 'first' },
    },
  ]);

  const marks = await readSessionMarks(ctx.tasks.context, 'conversation');

  expect(marks.sessionKey).toBe(`opening-${opened?.sequence}`);
});

test('it reads no persona hash from an opening recorded before openings kept it', async () => {
  const ctx = await setupTest();

  await writeRecords(ctx.tasks.context.log, [
    {
      kind: 'model.session_opened',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: { kind: 'first' },
    },
  ]);

  const marks = await readSessionMarks(ctx.tasks.context, 'conversation');

  expect(marks.openedPersonaHash).toBeNull();
});

test.each([
  ['an opening with no brief key', {}, true],
  ['an opening that accounted for no brief', { briefSequence: null }, false],
  ['an opening that accounted for a brief', { briefSequence: 16_031 }, false],
])('it reads %s as brief unmarked: %p', async (_case, payload, isBriefUnmarked) => {
  const ctx = await setupTest();

  await writeRecords(ctx.tasks.context.log, [
    {
      kind: 'model.session_opened',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 't4m2',
      payload,
    },
  ]);

  const marks = await readSessionMarks(ctx.tasks.context, 't4m2');

  expect(marks.isBriefUnmarked).toBe(isBriefUnmarked);
});

test('it reads a task with no opening as brief marked', async () => {
  const ctx = await setupTest();
  const marks = await readSessionMarks(ctx.tasks.context, 't4m2');

  expect(marks.isBriefUnmarked).toBeFalse();
});

test('it reads the marks of a session whose opening records the brief it accounted for', async () => {
  const ctx = await setupTest();

  await writeRecords(ctx.tasks.context.log, [
    {
      kind: 'model.session_opened',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'tide-1',
      payload: { briefSequence: 2 },
    },
  ]);

  const marks = await readSessionMarks(ctx.tasks.context, 'tide-1');

  expect(marks.hasOpening).toBe(true);
});

test('it reads the marks of a session whose opening holds a brief sequence', async () => {
  const ctx = await setupTest();

  await writeRecords(ctx.tasks.context.log, [
    {
      kind: 'model.session_opened',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 't4m2',
      payload: {
        model: 'claude-test-1',
        profile: 'default',
        kind: 'first',
        reason: null,
        lostSessionID: null,
        summarySequence: null,
        recentRecords: 0,
        recentEvents: 0,
        recalledThrough: 0,
        status: { start: 'first' },
        personaHash: 'sha256:persona',
        policyHash: 'sha256:policy',
        sessionKey: crypto.randomUUID(),
        briefSequence: 2,
      },
    },
  ]);

  const marks = await readSessionMarks(ctx.tasks.context, 't4m2');

  expect(marks.hasOpening).toBeTrue();
});

test('it reads past the worker records that a newer release wrote on a thread', async () => {
  const ctx = await setupTest();

  const definitions = { snapshotHash: 'sha256:test' };

  await writeRecords(ctx.tasks.context.log, [
    {
      kind: 'worker.run_started',
      definitions,
      thread: 'conversation',
      payload: {
        workerRunID: crypto.randomUUID(),
        shortID: 'w3k8',
        callID: crypto.randomUUID(),
        stepRunID: 'step-a',
        model: 'claude-test-1',
        profile: 'worker',
        tools: [],
        limits: { minutes: 10, turns: 25, tokens: 2_000_000, dollars: 2 },
        isTaskLimit: false,
      },
    },
    {
      kind: 'worker.turn_ended',
      definitions,
      thread: 'conversation',
      payload: { workerRunID: crypto.randomUUID(), turn: 1, dollars: 0.01 },
      erasable: { text: 'Found 3 cafes.' },
    },
  ]);

  const started = await readStartedTaskIDs(ctx.tasks.context, { end: 'open' });
  const marks = await readSessionMarks(ctx.tasks.context, 'conversation');

  expect({ started, hasOpening: marks.hasOpening }).toStrictEqual({
    started: [],
    hasOpening: false,
  });
});

test('it reads the skills the newest turn had seen', async () => {
  const ctx = await setupTest();

  await writeRecords(ctx.tasks.context.log, [
    {
      kind: 'model.turn_ended',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: { skillsSeen: [{ name: 'clock-reading', skillHash: 'sha256:a' }] },
    },
    {
      kind: 'model.turn_ended',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: { skillsSeen: [{ name: 'clock-reading', skillHash: 'sha256:b' }] },
    },
  ]);

  const marks = await readSessionMarks(ctx.tasks.context, 'conversation');

  expect(marks.skillsSeen).toStrictEqual([{ name: 'clock-reading', skillHash: 'sha256:b' }]);
});

test('it reads a turn record from a release that kept no skills as one that saw none', async () => {
  const ctx = await setupTest();

  await writeRecords(ctx.tasks.context.log, [
    {
      kind: 'model.turn_ended',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: { stopReason: 'end_turn' },
    },
  ]);

  const marks = await readSessionMarks(ctx.tasks.context, 'conversation');

  expect(marks.skillsSeen).toStrictEqual([]);
});
