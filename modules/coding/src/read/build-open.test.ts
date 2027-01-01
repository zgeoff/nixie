import { expect, test } from 'bun:test';
import { z } from 'zod';
import { startCodingHostWithRows } from '../test-utils/start-coding-host.ts';
import { readHistory } from './read-history.ts';

interface PageInput {
  readonly codingID: string;
  readonly before?: number | null;
}

async function setupTest() {
  const ctx = await startCodingHostWithRows();

  const entry = z.object({ what: z.string(), text: z.string().nullable() });
  const historyPage = z.object({ history: z.array(entry), next: z.number().nullable() });

  return {
    ...ctx,
    openHistory: async (input: PageInput) => {
      const opened = await ctx.readAs(null, 'coding.open', { ...input });

      return historyPage.parse(opened);
    },
  };
}

test('it replays your message and its answer in the history, newest first', async () => {
  const ctx = await setupTest();

  await ctx.connect();

  const codingID = await ctx.start('home');

  ctx.outside.say('session-1', { kind: 'note', label: 'blocked', text: 'The hinge is missing.' });

  await ctx.runWorker('coding.follow');
  await ctx.readAs(null, 'coding.message', { codingID, text: 'How far are you?' });

  ctx.outside.say('session-1', { kind: 'answered', messageRef: 'message-1', text: 'Half way.' });

  await ctx.runWorker('coding.follow');
  await ctx.rebuild();

  const page = await ctx.openHistory({ codingID });

  expect(page).toStrictEqual({
    history: [
      { what: 'answered', text: 'Half way.' },
      { what: 'message-sent', text: 'How far are you?' },
      { what: 'blocked', text: 'The hinge is missing.' },
    ],
    next: null,
  });
});

test('it leaves out what a thread asked the session', async () => {
  const ctx = await setupTest();

  await ctx.connect();

  const codingID = await ctx.start('home');

  await ctx.readAs('home', 'coding.message', { codingID, text: 'How far are you?' });

  const page = await ctx.openHistory({ codingID });

  expect(page).toStrictEqual({ history: [], next: null });
});

test('it shows a message as waiting until the service has answered for it', async () => {
  const ctx = await setupTest();

  await ctx.connect();

  const codingID = await ctx.start('home');

  const held = ctx.outside.holdNextReply('message');
  const sending = ctx.readAs(null, 'coding.message', { codingID, text: 'How far are you?' });

  await held.reached;

  const page = await ctx.openHistory({ codingID });

  held.release();

  await sending;

  expect(page).toStrictEqual({
    history: [{ what: 'message-waiting', text: 'How far are you?' }],
    next: null,
  });
});

test('it shows a message that the service refused as failed', async () => {
  const ctx = await setupTest();

  await ctx.connect();

  const codingID = await ctx.start('home');

  ctx.outside.setFailure('message', { kind: 'refused', reason: 'busy', canClear: false });

  await ctx.callAs(null, 'coding.message', { codingID, text: 'How far are you?' });

  const page = await ctx.openHistory({ codingID });

  expect(page).toStrictEqual({
    history: [{ what: 'message-failed', text: 'How far are you?' }],
    next: null,
  });
});

test.each([
  { choice: 'happened', what: 'message-sent' },
  { choice: 'drop', what: 'message-unsure' },
])('it shows a message that nobody confirmed as $what once you answer $choice', async (row) => {
  const ctx = await setupTest();

  await ctx.connect();

  const codingID = await ctx.start('home');

  ctx.outside.setFailure('message', { kind: 'unknown', reason: 'no answer came' });

  await ctx.sendAs(null, 'coding.message', { codingID, text: 'How far are you?' });
  await ctx.advance(120_000);
  await ctx.advance(480_000);
  await ctx.answerQuestion('coding.message', row.choice);
  await ctx.advance(0);
  await ctx.rebuild();

  const page = await ctx.openHistory({ codingID });

  expect(page).toStrictEqual({
    history: [{ what: row.what, text: 'How far are you?' }],
    next: null,
  });
});

test('it pages through your messages and what the session did as one history', async () => {
  const ctx = await setupTest();

  await ctx.connect();

  const codingID = await ctx.start('home');

  await ctx.readAs(null, 'coding.message', { codingID, text: 'How far are you?' });

  for (let number = 1; number <= 50; number += 1) {
    ctx.outside.say('session-1', { kind: 'note', label: 'progress', text: `Slat ${number}.` });
  }

  await ctx.runWorker('coding.follow');

  const openedIDs: string[] = [];

  const newest = await ctx.readCoding((tx) =>
    readHistory(
      {
        ...tx,
        readPayloads: (ids) => {
          openedIDs.push(...ids);

          return tx.readPayloads(ids);
        },
      },
      codingID,
    ),
  );

  const earlier = await ctx.openHistory({ codingID, before: newest.next });

  expect({
    count: newest.entries.length,
    opened: openedIDs.toSorted(),
    oldest: newest.entries.at(-1),
    earlier,
  }).toStrictEqual({
    opened: newest.entries.map((entry) => entry.eventID).toSorted(),
    count: 50,
    oldest: expect.objectContaining({ what: 'progress', text: 'Slat 1.' }),
    earlier: { history: [{ what: 'message-sent', text: 'How far are you?' }], next: null },
  });
});

test('it keeps activity but removes the messages once you forget the session', async () => {
  const ctx = await setupTest();

  await ctx.connect();

  const codingID = await ctx.start('home');

  await ctx.readAs(null, 'coding.message', { codingID, text: 'Is the plum latch on?' });

  const readRows = () =>
    ctx.readCoding((tx) => tx.db.selectFrom('coding_messages').selectAll().execute());

  const before = await readRows();

  await ctx.readAs(null, 'coding.stop', { codingID });
  await ctx.readAs(null, 'coding.forget', { codingID });

  const live = await readRows();
  const logged = await ctx.readLoggedText();
  const opened = await ctx.callAs(null, 'coding.open', { codingID });

  await ctx.rebuild();

  const rebuilt = await readRows();

  expect({
    before,
    live,
    rebuilt,
    holds: logged.includes('Is the plum latch on?'),
    opened,
  }).toMatchObject({
    before: [{ session_id: codingID }],
    live: [],
    rebuilt: [],
    holds: true,
    opened: { kind: 'refused', refusal: { kind: 'unknown-session' } },
  });
});
