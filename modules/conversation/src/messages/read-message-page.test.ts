import { expect, test } from 'bun:test';
import { EVENTS_OWNER } from '@heynixie/events';
import { seedDamagedPayload } from '@heynixie/events/test-utils';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { conversation } from '../conversation.ts';
import { pickDoneValue } from '../test-utils/pick-done-value.ts';
import { readMessagePage } from './read-message-page.ts';

async function setupTest() {
  const inbox = conversation({ threadOnlySenders: [] });

  const testHost = await startTestHost({ features: [inbox.feature], startMs: 1000 });

  const owner = testHost.capability();

  return {
    owner,
    post: async (text: string) => {
      const posted = await owner.act('conversation.post', { text });

      return pickDoneValue(posted).messageID;
    },
    damage: async (messageID: string) => {
      const row = await testHost.store.withReadTransaction((tx) =>
        EVENTS_OWNER.toTables(tx)
          .selectFrom('events_log')
          .select('event_id')
          .where('subject_id', '=', messageID)
          .executeTakeFirstOrThrow(),
      );

      await seedDamagedPayload(testHost.store, row.event_id);
    },

    // One page of the oldest messages, with the statements it took.
    readPage: (limit: number) =>
      testHost.read(inbox.feature, async (tx) => {
        const statements = testHost.store.recordStatements();

        const page = await readMessagePage(tx, { limit });

        return { messages: page.map((entry) => entry.message), statements: [...statements] };
      }),
  };
}

test('it reads present, forgotten and damaged messages in one page, and never asks for a forgotten payload', async () => {
  const ctx = await setupTest();
  const first = await ctx.post('Order the seeds');
  const forgotten = await ctx.post('A slip of the tongue');
  const damaged = await ctx.post('Prune the plum');
  const last = await ctx.post('Sharpen the spade');

  await ctx.owner.act('conversation.forget', { messageID: forgotten });
  await ctx.damage(damaged);

  const page = await ctx.readPage(10);

  const head = { atMs: 1000, author: { kind: 'actor', actorID: 'owner' } } as const;

  expect(page.messages).toStrictEqual([
    { messageID: first, ...head, state: 'present', text: 'Order the seeds' },
    { messageID: forgotten, ...head, state: 'forgotten' },
    {
      messageID: damaged,
      ...head,
      state: 'damaged',
      detail: expect.stringContaining('could not be opened'),
    },
    { messageID: last, ...head, state: 'present', text: 'Sharpen the spade' },
  ]);

  const opened = page.statements.find((statement) =>
    statement.sql.startsWith('select * from "events_log"'),
  );

  expect(opened?.parameters).toHaveLength(3);
});

test('it reads a page of 5 messages in as many statements as a page of 1', async () => {
  const ctx = await setupTest();

  for (const text of ['One', 'Two', 'Three', 'Four', 'Five']) {
    await ctx.post(text);
  }

  const one = await ctx.readPage(1);
  const five = await ctx.readPage(5);

  expect({ messages: five.messages.length, statements: five.statements.length }).toStrictEqual({
    messages: 5,
    statements: one.statements.length,
  });
});
