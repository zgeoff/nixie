import { expect, test } from 'bun:test';
import { removeTestRecordKey } from '@heynixie/log/test-utils';
import { createFakeClock } from '@zgeoff/testing/clock';
import { runExpiry } from '../expiry/run-expiry';
import {
  startTestMemory,
  writeModelReplyRecord,
  writeOwnerMessageRecord,
  writeTaskMessageRecord,
  writeToolResultRecord,
} from '../test-utils';
import { readCitedSources } from './read-cited-sources';

async function setupTest() {
  const memory = await startTestMemory();

  return {
    memory,
    cite: (eventIDs: readonly number[]) => readCitedSources(memory.log, eventIDs),
    writeOwnerMessage: (thread: string, text: string) =>
      writeOwnerMessageRecord(memory.log, {
        thread,
        text,
        spans: [{ start: 0, end: text.length, source: 'typed' }],
      }),
  };
}

test('it sets the kind of an owner message from its record', async () => {
  const ctx = await setupTest();
  const message = await ctx.writeOwnerMessage('conversation', 'I fly to Lisbon on 3 March');
  const awaited = await ctx.cite([message]);

  expect(awaited).toStrictEqual({
    status: 'ok',
    sources: [{ eventID: message, kind: 'owner_message', tool: null, task: null }],
    ruleSources: ['owner'],
  });
});

test('it sets the kind of an assistant message from its record', async () => {
  const ctx = await setupTest();

  const reply = await writeModelReplyRecord(ctx.memory.log, {
    thread: 'conversation',
    text: 'Your flight is on 3 March.',
  });

  const awaited = await ctx.cite([reply]);

  expect(awaited).toStrictEqual({
    status: 'ok',
    sources: [{ eventID: reply, kind: 'assistant_message', tool: null, task: null }],
    ruleSources: [],
  });
});

test('it names the tool of a tool result from the call it answers', async () => {
  const ctx = await setupTest();

  const result = await writeToolResultRecord(ctx.memory.log, {
    thread: 'conversation',
    tool: 'mail.read',
    page: 'The flight leaves at 9:40.',
  });

  const awaited = await ctx.cite([result]);

  expect(awaited).toStrictEqual({
    status: 'ok',
    sources: [{ eventID: result, kind: 'tool_result', tool: 'mail.read', task: null }],
    ruleSources: ['outside'],
  });
});

test('it sets the task of an event that sits in the thread of a task', async () => {
  const ctx = await setupTest();

  const message = await writeTaskMessageRecord(ctx.memory.log, {
    thread: 'k3x9m2p7qa',
    from: 't4m2',
    body: 'The flight is booked.',
  });

  const awaited = await ctx.cite([message]);

  expect(awaited).toStrictEqual({
    status: 'ok',
    sources: [{ eventID: message, kind: 'task_message', tool: null, task: 'k3x9m2p7qa' }],
    ruleSources: ['task'],
  });
});

test('it opens an event of another thread than the conversation', async () => {
  const ctx = await setupTest();
  const message = await ctx.writeOwnerMessage('k3x9m2p7qa', 'Pick the window seat');
  const awaited = await ctx.cite([message]);

  expect(awaited).toStrictEqual({
    status: 'ok',
    sources: [{ eventID: message, kind: 'owner_message', tool: null, task: 'k3x9m2p7qa' }],
    ruleSources: ['owner'],
  });
});

test('it cites an event once however often the call names it', async () => {
  const ctx = await setupTest();
  const message = await ctx.writeOwnerMessage('conversation', 'I fly to Lisbon on 3 March');
  const awaited = await ctx.cite([message, message]);

  expect(awaited).toStrictEqual({
    status: 'ok',
    sources: [{ eventID: message, kind: 'owner_message', tool: null, task: null }],
    ruleSources: ['owner'],
  });
});

test('it names each event that matches no record, with the rule sources of those that opened', async () => {
  const ctx = await setupTest();
  const message = await ctx.writeOwnerMessage('conversation', 'I fly to Lisbon on 3 March');
  const awaited = await ctx.cite([message, 99_999, 88_888]);

  expect(awaited).toStrictEqual({
    status: 'unknown',
    eventIDs: [99_999, 88_888],
    ruleSources: ['owner'],
  });
});

test('it names an event that is no message or result, such as a call', async () => {
  const ctx = await setupTest();

  const result = await writeToolResultRecord(ctx.memory.log, {
    thread: 'conversation',
    tool: 'mail.read',
    page: 'The flight leaves at 9:40.',
  });

  const awaited = await ctx.cite([result - 1]);

  expect(awaited).toStrictEqual({
    status: 'unknown',
    eventIDs: [result - 1],
    ruleSources: expect.toBeArray(),
  });
});

test('it names an event that was forgotten', async () => {
  const ctx = await setupTest();
  const message = await ctx.writeOwnerMessage('conversation', 'I fly to Lisbon on 3 March');

  await removeTestRecordKey(ctx.memory.log, message);

  const awaited = await ctx.cite([message]);

  expect(awaited).toStrictEqual({ status: 'unknown', eventIDs: [message], ruleSources: [] });
});

test('it names a tool result whose text expired', async () => {
  const dayMs = 86_400_000;
  const clock = createFakeClock({ startMs: Date.UTC(2026, 0, 1) });

  const memory = await startTestMemory({ logClock: clock, clock });

  const result = await writeToolResultRecord(memory.log, {
    thread: 'conversation',
    tool: 'mail.read',
    page: 'The flight leaves at 9:40.',
  });

  await runExpiry(memory.expiry, {
    nowMs: clock.now() + 400 * dayMs,
    expireAfterMs: 365 * dayMs,
    batchSize: 500,
  });

  const awaited = await readCitedSources(memory.log, [result]);

  expect(awaited).toStrictEqual({
    status: 'unknown',
    eventIDs: [result],
    ruleSources: [],
  });
});
