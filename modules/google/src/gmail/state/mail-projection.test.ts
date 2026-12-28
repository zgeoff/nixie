import { expect, test } from 'bun:test';
import { createProjectionStore } from '@heynixie/kernel/test-utils';
import { buildOwner } from '@heynixie/storage';
import { GOOGLE_MIGRATIONS } from '../../schema/google-migrations.ts';
import type { GoogleTables } from '../../types.ts';
import { mailProjection } from './mail-projection.ts';

async function setupTest() {
  const store = await createProjectionStore({
    owner: buildOwner<GoogleTables>('google', GOOGLE_MIGRATIONS),
    projection: mailProjection,
    readRows: async (db) => {
      const sent = await db.selectFrom('google_sent').selectAll().execute();
      const places = await db.selectFrom('google_places').selectAll().execute();

      return [...sent, ...places];
    },
  });

  return {
    ...store,
    queue: () =>
      store.append(
        {
          kind: 'google.mail-queued',
          subject: { type: 'google.message', id: 'msg-1' },
          clear: { accountID: 'acc-1' },
        },
        1000,
      ),
    send: () =>
      store.append(
        {
          kind: 'google.mail-sent',
          subject: { type: 'google.message', id: 'msg-1' },
          clear: { threadDigest: 'digest-1' },
          payload: { googleID: '18c1', threadGoogleID: 't-1' },
        },
        2000,
      ),
    poll: (sentSeq: number) =>
      store.append(
        {
          kind: 'google.polled',
          subject: { type: 'google.account', id: 'acc-1' },
          clear: { place: '102', sentSeq },
        },
        3000,
      ),
  };
}

test('it keeps a sent mail with its thread, and where the poll is', async () => {
  const ctx = await setupTest();

  await ctx.queue();

  const sent = await ctx.send();

  await ctx.poll(sent.seq - 1);

  const rows = await ctx.readLiveAndRebuilt();

  const expected = [
    {
      message_id: 'msg-1',
      account_id: 'acc-1',
      thread_digest: 'digest-1',
      event_id: sent.eventID,
      seq: sent.seq,
      is_read: 0 as const,
    },
    { account_id: 'acc-1', place: '102', polled_at_ms: 3000 },
  ];

  expect(rows).toStrictEqual({ live: expected, rebuilt: expected });
});

test.each([
  { title: 'with a reply wait', hasWait: true, erased: false, late: false },
  { title: 'when the message goes after the receipt', hasWait: true, erased: false, late: true },
  { title: 'without a reply wait', hasWait: false, erased: false, late: false },
  { title: 'after account erasure', hasWait: true, erased: true, late: false },
])('it rebuilds a late receipt $title', async (row) => {
  const ctx = await setupTest();

  await ctx.queue();

  const subject = { type: 'google.message', id: 'msg-1' };

  if (!row.late) {
    await ctx.erase({ subject });
  }

  const receipt = await ctx.append(
    {
      kind: 'google.mail-sent',
      subject: { type: 'google.account', id: 'acc-1' },
      clear: { messageID: 'msg-1', threadDigest: 'digest-1' },
      payload: row.hasWait ? { threadGoogleID: 't-1' } : {},
    },
    2000,
  );

  if (row.late) {
    await ctx.erase({ subject });
  }

  if (row.erased) {
    await ctx.erase({ subject: { type: 'google.account', id: 'acc-1' } });
  }

  const rows = await ctx.readLiveAndRebuilt();

  const expected = [
    {
      message_id: 'msg-1',
      account_id: 'acc-1',
      thread_digest: 'digest-1',
      event_id: row.hasWait && !row.erased ? receipt.eventID : null,
      seq: receipt.seq,
      is_read: 0 as const,
    },
  ];

  expect(rows).toStrictEqual({ live: expected, rebuilt: expected });
});

test('it marks the mails whose thread the poll has read, and keeps one whose words went', async () => {
  const ctx = await setupTest();

  await ctx.queue();

  const sent = await ctx.send();
  const polled = await ctx.poll(sent.seq);

  await ctx.erase({ subject: { type: 'google.message', id: 'msg-1' } });
  await ctx.erase({ eventID: polled.eventID });

  const rows = await ctx.readLiveAndRebuilt();

  expect(rows.rebuilt).toStrictEqual(rows.live);

  expect(rows.live).toStrictEqual([
    {
      message_id: 'msg-1',
      account_id: 'acc-1',
      thread_digest: 'digest-1',
      event_id: null,
      seq: sent.seq,
      is_read: 1,
    },
  ]);
});
