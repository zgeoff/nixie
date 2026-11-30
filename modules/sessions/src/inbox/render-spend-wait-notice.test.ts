import { expect, test } from 'bun:test';
import { spendWaitNoticeCodec } from '@heynixie/log/pause';
import { readRecords, writeRecords } from '@heynixie/log/records';
import invariant from 'tiny-invariant';
import { buildMockTaskMessageView } from '../test-utils/build-mock-task-message-view';
import { startTestTasks } from '../test-utils/start-test-tasks';
import { readTurnBatch } from '../turn/read-turn-batch';
import { renderToldWaitNotices } from './render-told-wait-notices';

async function setupTest() {
  const tasks = await startTestTasks();

  // the clock stands at 13 Nov 2026
  tasks.clock.advance(28 * 86_400_000);

  return {
    ...tasks,
    readInbox: (
      inbox: Parameters<typeof readTurnBatch>[1],
      toldWaitNotices: ReadonlySet<number> = new Set(),
    ) =>
      readTurnBatch(
        { log: tasks.context.log, readDefinitionVersion: () => Promise.resolve(null) },
        inbox,
        {
          times: { defaultZone: 'UTC', now: new Date(tasks.clock.now()) },
          view: buildMockTaskMessageView(),
          imageBudget: { bytes: 24 * 1024 * 1024, count: 100 },
          toldWaitNotices,
        },
      ),
    writeWaitNotice: () =>
      writeRecords(tasks.context.log, [
        {
          kind: spendWaitNoticeCodec.kind,
          definitions: tasks.context.definitions(),
          thread: 'task-a',
          payload: spendWaitNoticeCodec.encode({
            shortID: 'w1x2',
            taskID: 'task-a',
            sinceMs: tasks.clock.now() - 5 * 60_000,
            untilMs: tasks.clock.now(),
          }),
        },
      ]),
    readWaitNotices: () =>
      readRecords(tasks.context.log, {
        afterSequence: 0,
        thread: 'task-a',
        kinds: ['spend.wait_notice'],
      }),
  };
}

test('it tells the model its next wake that it waited about so many minutes for a limit, with no dollar figure and no route', async () => {
  const ctx = await setupTest();

  await ctx.writeWaitNotice();

  const notices = await ctx.readWaitNotices();
  const batch = await ctx.readInbox(notices.map((notice) => notice.record));

  const message = batch.messages.map((entry) => entry.text).join('\n');

  expect(message).toInclude(
    'This task waited about 5 min for a spending limit and has resumed. Nothing was lost.',
  );

  // the message's id is random hex, so a figure counts only as a whole word
  expect(message).not.toMatch(/\$|dollar|\bplan\b|\b41(?:\.2)?\b/u);

  // a row number is no ID for the model to read; the notice's short ID is, and it stays the same
  expect(message).not.toInclude(`[#${String(notices[0]?.record.sequence)}]`);

  invariant(notices[0] !== undefined, 'the notice was written');

  const shortID = spendWaitNoticeCodec.decode(notices[0].record.payload).shortID;

  const again = await ctx.readInbox(notices.map((notice) => notice.record));

  expect([message, again.messages.map((entry) => entry.text).join('\n')]).toSatisfyAll(
    (text: string) => text.includes(`[${shortID}] This task waited`),
  );
});

test("it takes a notice that a turn's opening told with no text, so the read cursor passes it", async () => {
  const ctx = await setupTest();

  await ctx.writeWaitNotice();

  const notices = await ctx.readWaitNotices();

  const inbox = notices.map((notice) => notice.record);

  const batch = await ctx.readInbox(inbox, new Set(inbox.map((record) => record.sequence)));

  expect(batch).toStrictEqual({ records: inbox, messages: [], silent: inbox });
});

test("it tells a notice in a turn's opening with the notice's short ID and the same text as the batch, each time", async () => {
  const ctx = await setupTest();

  await ctx.writeWaitNotice();

  const notices = await ctx.readWaitNotices();

  const inbox = notices.map((notice) => notice.record);
  const times = { defaultZone: 'UTC', now: new Date(ctx.clock.now()) };

  const batch = await ctx.readInbox(inbox);

  const shown = batch.messages.map((entry) => entry.text).join('\n\n');

  expect([renderToldWaitNotices(inbox, times), renderToldWaitNotices(inbox, times)]).toStrictEqual([
    shown,
    shown,
  ]);
});
