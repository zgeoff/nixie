import { expect, test } from 'bun:test';
import { cpSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { listOwnerSchemas } from '@heynixie/kernel';
import { buildOwner } from '@heynixie/storage';
import { openSqliteStore } from '@heynixie/store-sqlite';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { startAssistantTestHost } from '../loop/test-utils/start-assistant-test-host.ts';
import { writeTestNote } from '../notebook/test-utils/write-test-note.ts';
import type { TestNote } from '../notebook/test-utils/write-test-note.ts';
import { getTestAgent } from '../test-utils/get-test-agent.ts';
import { postTestMessage } from '../test-utils/post-test-message.ts';

interface EventRows {
  readonly events_log: {
    readonly kind: string;
    readonly subject_id: string;
    readonly payload: Uint8Array | null;
  };
}

async function setupTest() {
  const testHost = await startAssistantTestHost([{ text: 'Noted.' }]);

  const nixie = testHost.nixie;
  const you = nixie.you;

  const assistant = nixie.host.capability(getTestAgent(nixie), [
    'conversation.forget',
    'kernel.activity',
    'notebook.find',
    'notebook.forget',
  ]);

  return {
    ...testHost,
    you,
    assistant,

    seed: {
      message: async () => {
        const posted = await postTestMessage(you, { message: 'Buy marigold seed' });

        invariant(posted.kind === 'done', `the post ended ${posted.kind}`);

        return ['conversation.forget', { messageID: posted.value.messageID }] as const;
      },
      note: async () => {
        const written = await writeTestNote(testHost.nixie, {
          title: 'Marigold ledger',
          body: 'Rows.',
        });

        invariant(written.kind === 'done', `the note write ended ${written.kind}`);

        return ['notebook.forget', { noteID: written.value.noteID, version: 1 }] as const;
      },
    },
    approveOpenQuestion: async () => {
      const listed = await you.act('kernel.questions', { state: 'open' });

      invariant(listed.kind === 'done', `the question list ended ${listed.kind}`);

      const [question] = listed.value;

      invariant(question?.description.kind === 'drawn', 'the forget waits, with a description');

      return you.act('kernel.answer', {
        questionID: question.id,
        choice: 'approve',
        seenDescriptionVersion: question.description.version,
      });
    },

    writeNote: (note: TestNote) => writeTestNote(testHost.nixie, note),
    readWithWord: async (word: string) => {
      // Read before the searches, whose own input holds the word.
      const activity = await you.act('kernel.activity', {});
      const found = await assistant.act('kernel.activity', { query: word });
      const notes = await assistant.act('notebook.find', { query: word });

      invariant(found.kind === 'done', `the activity search ended ${found.kind}`);
      invariant(notes.kind === 'done', `the note search ended ${notes.kind}`);
      invariant(activity.kind === 'done', `the activity read ended ${activity.kind}`);

      const results = [];

      for (const record of activity.value.records) {
        const result = await you.act('kernel.result', { actionID: record.id });

        results.push(result);
      }

      const texts = [...activity.value.records, ...results].map((held) => JSON.stringify(held));

      return {
        found: found.value.records.map((record) => record.summary),
        notes: JSON.stringify(notes.value).match(new RegExp(word, 'giu')) ?? [],
        kept: texts.filter((text) => text.toLowerCase().includes(word)),
      };
    },
    readWriteAheadLog: () => readFileSync(join(testHost.folder, 'nixie.db-wal')).toString('latin1'),

    // Read from a copy, because the running host holds the store.
    readSealedResult: async (actionID: string) => {
      const copyPath = join(testHost.folder, 'copy.db');

      for (const suffix of ['', '-wal']) {
        cpSync(join(testHost.folder, `nixie.db${suffix}`), `${copyPath}${suffix}`);
      }

      const opened = await openSqliteStore(copyPath, {
        log: throwHookFailure,
      });

      invariant(opened.kind === 'opened', `the copy did not open: ${opened.kind}`);

      const schema = listOwnerSchemas([]).find((owner) => owner.name === 'events');

      invariant(schema !== undefined, 'the event log has an owner schema');

      const events = buildOwner<EventRows>(schema.name, schema.migrations);

      const row = await opened.store.withReadTransaction((tx) =>
        events
          .toTables(tx)
          .selectFrom('events_log')
          .select('payload')
          .where('kind', '=', 'kernel.action-settled')
          .where('subject_id', '=', actionID)
          .executeTakeFirstOrThrow(),
      );

      await opened.store.close();

      invariant(row.payload !== null, 'the store holds the sealed result');

      return Buffer.from(row.payload).toString('latin1');
    },
    readSummaries: async (operation: string) => {
      const activity = await you.act('kernel.activity', {});

      invariant(activity.kind === 'done', `the activity read ended ${activity.kind}`);

      return activity.value.records
        .filter((record) => record.operation === operation)
        .map((record) => record.summary);
    },
  };
}

test.each([
  [
    'message',
    {
      sentence: 'Forget this message',
      fields: [{ label: 'Message', value: 'gone, or already forgotten' }],
    },
  ],
  ['note', { sentence: 'Forget a note, for good', fields: [{ label: 'Note', value: 'gone' }] }],
] as const)(
  'it retains the activity for a %s you forget and records the forget',
  async (item, summary) => {
    const ctx = await setupTest();
    const [operation, input] = await ctx.seed[item]();
    const forgotten = await ctx.you.actByName(operation, input);
    const held = await ctx.readWithWord('marigold');
    const summaries = await ctx.readSummaries(operation);

    expect({ forgotten: forgotten.kind, held, summaries }).toStrictEqual({
      forgotten: 'done',
      held: {
        found: [expect.anything()],
        notes: [],
        kept: expect.arrayContaining([expect.stringMatching(/marigold/iu)]),
      },
      summaries: [summary],
    });
  },
);

test('it tells a client that connects of the turn that a heartbeat opens, while its first request still runs', async () => {
  const ctx = await setupTest();

  const answer = Promise.withResolvers<void>();

  const thread = await ctx.openThread('Mind the seedlings.');

  await waitFor(async () => {
    const turns = await ctx.you.act('agent.turns', { threadID: thread.inboxID, sinceMs: 0 });

    expect(turns).toMatchObject({ value: [{ outcome: 'finished' }] });
  });

  ctx.scripted.push({ text: 'They are fine.', gate: answer.promise });

  await ctx.you.act('conversation.set-heartbeat', { threadID: thread.threadID, minutes: 15 });

  ctx.advanceClock(15 * 60_000);

  await waitFor(() => {
    expect(ctx.scripted.requests).toHaveLength(2);
  });

  const previews = await ctx.nixie.readCurrentPreviews();

  answer.resolve();

  expect(previews).toStrictEqual([
    { kind: 'turn-started', threadID: thread.inboxID, turnID: expect.any(String) },
  ]);
});

test('it leaves no expired result in the write-ahead log', async () => {
  const ctx = await setupTest();
  const written = await ctx.writeNote({ title: 'Shed', body: 'Rakes.' });

  invariant(written.kind === 'done', `the note write ended ${written.kind}`);

  const sealed = await ctx.readSealedResult(written.actionID);

  invariant(ctx.readWriteAheadLog().includes(sealed), 'the write-ahead log holds the result');

  ctx.advanceClock(31_536_000_000);

  await waitFor(() => {
    expect(ctx.readWriteAheadLog().includes(sealed)).toBe(false);
  });
});

test.each([
  [
    'message',
    {
      sentence: 'Forget this message',
      fields: [{ label: 'Message', value: 'gone, or already forgotten' }],
    },
  ],
  ['note', { sentence: 'Forget a note, for good', fields: [{ label: 'Note', value: 'gone' }] }],
] as const)(
  'it retains the activity for a %s after you approve forgetting it',
  async (item, summary) => {
    const ctx = await setupTest();
    const [operation, input] = await ctx.seed[item]();
    const asked = await ctx.assistant.actByName(operation, input);
    const answered = await ctx.approveOpenQuestion();
    const held = await ctx.readWithWord('marigold');
    const summaries = await ctx.readSummaries(operation);

    expect({ asked: asked.kind, answered, held, summaries }).toStrictEqual({
      asked: 'asked',
      answered: expect.objectContaining({
        kind: 'done',
        value: { kind: 'answered', result: expect.objectContaining({ kind: 'done' }) },
      }),
      held: {
        found: [expect.anything()],
        notes: [],
        kept: expect.arrayContaining([expect.stringMatching(/marigold/iu)]),
      },
      summaries: [summary],
    });
  },
);
