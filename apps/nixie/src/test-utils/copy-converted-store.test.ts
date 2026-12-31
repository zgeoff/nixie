import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { seedHistory, seedStaleProjections } from '@heynixie/events/test-utils';
import { field, openInstallation } from '@heynixie/kernel';
import { manualClock, startManualHost } from '@heynixie/kernel/test-utils';
import { openRootKeyRing } from '@heynixie/store-sqlite';
import {
  openInlineStore,
  readTableRows,
  throwHookFailure,
} from '@heynixie/store-sqlite/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { buildNixie } from '../start/build-nixie.ts';
import { NIXIE_ROLES } from '../start/constants.ts';
import type { NixieHost } from '../start/open-nixie-host.ts';
import { systemIDs } from '../start/system-ids.ts';
import { startInlineNixie } from '../start/test-utils/start-inline-nixie.ts';
import { copyConvertedStore } from './copy-converted-store.ts';
import { createTestStack } from './create-test-stack.ts';

async function setupTest() {
  const stack = createTestStack();

  const folder = await mkdtemp(join(tmpdir(), 'nixie-converted-store-'));

  stack.defer(() => rm(folder, { recursive: true, force: true }));

  const clock = manualClock(Date.parse('2026-03-02T10:05:00.000Z'));
  const deps = { clock, ids: systemIDs, log: throwHookFailure };

  const files = await copyConvertedStore(folder);

  const openKey = () => {
    const opened = openRootKeyRing(files.rootKeyPath);

    invariant(opened.kind === 'opened', 'the root key opens');

    return opened;
  };

  return {
    clock,
    readRows: (table: string) => readTableRows(files.dataPath, table),
    start: async () => {
      const started = await startInlineNixie({ ...files, homeZone: 'UTC' }, deps);

      invariant(started.kind === 'started', () => JSON.stringify(started));

      stack.defer(async () => {
        await started.nixie.stop({ graceMs: 0 });
      });

      return started.nixie;
    },

    // Runs a worker only when the test asks for it.
    startManual: async () => {
      const store = await openInlineStore(files.dataPath, deps);

      stack.defer(() => store.close());

      const installation = await openInstallation(store, {
        ...openKey(),
        ...deps,
        roles: NIXIE_ROLES,
      });

      invariant(installation.kind === 'opened', 'the converted store is installed');

      const nixie = buildNixie(installation.actors, { ...deps, homeZone: 'UTC' });

      stack.defer(() => nixie.built.search.close());

      const started = await startManualHost(installation, nixie.plan, 'held');

      invariant(started.kind === 'started', () => JSON.stringify(started));

      stack.defer(async () => {
        await started.host.stop({ graceMs: 0 });
      });

      return started;
    },
    markStale: async () => {
      const store = await openInlineStore(files.dataPath, deps);

      try {
        await seedStaleProjections(store);
      } finally {
        await store.close();
      }
    },
    seedHeldStart: async (waitID: string) => {
      const store = await openInlineStore(files.dataPath, deps);

      try {
        await store.withWriteTransaction((tx) =>
          seedHistory(tx, { keyRing: openKey().keyRing, ids: systemIDs }, [
            {
              eventID: systemIDs.uuid(),
              atMs: clock.now(),
              actorID: 'system/clock',
              kind: 'conversation.legacy-threads-converted',
              subject: { type: 'conversation.stop', id: systemIDs.uuid() },
              clear: { held: [{ waitID, reason: 'unavailable-time' }] },
              content: { kind: 'present', payload: {} },
            },
          ]),
        );
      } finally {
        await store.close();
      }
    },
    readThreads: async (you: NixieHost['you']) => {
      const listed = await you.act('conversation.list', {});

      invariant(listed.kind === 'done', () => JSON.stringify(listed));

      const threads = await Promise.all(
        listed.value.items.map(async (item) => {
          const read = await you.act('conversation.read-thread', {
            threadID: field.id('conversation.thread').parse(item.threadID),
          });

          invariant(read.kind === 'done', () => JSON.stringify(read));

          return {
            threadID: item.threadID,
            subject: read.value.thread.subject,
            messages: read.value.messages.map((message) => ({
              messageID: message.messageID,
              author: message.author.kind,

              // Each read fences outside words with a new random name.
              text: message.text?.replaceAll(/fence="\w+"/gu, 'fence=""') ?? null,
            })),
          };
        }),
      );

      // Each message that a thread shows, as its ID and its words.
      const texts = threads.flatMap((thread) =>
        thread.messages.map((message) => [message.messageID, message.text] as const),
      );

      return { threads, texts };
    },
  };
}

test('it shows each thread that was a task with its words, also after every projection is rebuilt', async () => {
  const ctx = await setupTest();
  const first = await ctx.start();
  const shown = await ctx.readThreads(first.you);

  await first.stop({ graceMs: 0 });
  await ctx.markStale();

  const second = await ctx.start();
  const rebuilt = await ctx.readThreads(second.you);

  expect(rebuilt).toStrictEqual(shown);

  expect(
    shown.threads.map((thread) => [thread.subject, thread.messages.map((message) => message.text)]),
  ).toIncludeSameMembers([
    [
      'marrowfat-9417 Print labels marrowfat-9417',
      [
        'marrowfat-9417 Print labels for the jars. marrowfat-9417',
        'nixie could not answer: the model provider refused the request (invalid_request). The last error:\nmarrowfat-9417 The label printer is jammed. marrowfat-9417',
      ],
    ],
    [
      'marrowfat-9417 Sweep the floor marrowfat-9417',
      ['marrowfat-9417 Sweep the studio. marrowfat-9417'],
    ],
    [
      'marrowfat-9417 Track the kiln marrowfat-9417',
      [
        'marrowfat-9417 Check the clock before the glaze cools. marrowfat-9417',
        'marrowfat-9417 Use the studio clock. marrowfat-9417',
        'marrowfat-9417 The glaze is cooling. marrowfat-9417',
        'marrowfat-9417 Record the kiln reading. marrowfat-9417',
        'marrowfat-9417 The reading is waiting for approval. marrowfat-9417',
      ],
    ],
    [
      'marrowfat-9417 Check the ledger marrowfat-9417',
      ['marrowfat-9417 Read the ledger after the studio is quiet. marrowfat-9417'],
    ],
    [
      'marrowfat-9417 Check the lock marrowfat-9417',
      [
        'marrowfat-9417 Record whether the studio is locked. marrowfat-9417',
        'It is 2026-03-02T10:00:00+00:00 (Monday).',
        'marrowfat-9417 There are six clean brushes. marrowfat-9417',
      ],
    ],
    [
      'marrowfat-9417 Count the brushes marrowfat-9417',
      [
        'marrowfat-9417 Count the clean brushes. marrowfat-9417',
        'It is 2026-03-02T10:00:00+00:00 (Monday).',
        'marrowfat-9417 The studio is locked. marrowfat-9417',
      ],
    ],
    [
      'marrowfat-9417 Check the vents marrowfat-9417',
      ['marrowfat-9417 Check the upper vent. marrowfat-9417'],
    ],
    [
      'Conversation',
      [
        'Report from the task "marrowfat-9417 Count the brushes marrowfat-9417":\n\nmarrowfat-9417 The studio is locked. marrowfat-9417',
        'Report from the task "marrowfat-9417 Check the lock marrowfat-9417":\n\nmarrowfat-9417 There are six clean brushes. marrowfat-9417',
        'The task "marrowfat-9417 Print labels marrowfat-9417" failed and did no more work.\n\nnixie could not answer: the model provider refused the request (invalid_request). The last error:\n<tool-result source="untrusted" fence="">\nmarrowfat-9417 The label printer is jammed. marrowfat-9417\n</tool-result fence="">',
        'Report from the task "marrowfat-9417 Pack a gift marrowfat-9417":\n\nmarrowfat-9417 The spare brush is wrapped. marrowfat-9417',
        'marrowfat-9417 Send the studio our count. marrowfat-9417',
        'marrowfat-9417 I sent the count. marrowfat-9417',
        'marrowfat-9417 Send the studio the closing time. marrowfat-9417',
        'marrowfat-9417 I tried to send the closing time. marrowfat-9417',
        'marrowfat-9417 Send the studio the new opening time. marrowfat-9417',
        'marrowfat-9417 I asked before sending. marrowfat-9417',
        'marrowfat-9417 Do all that is on my list. marrowfat-9417',
        'marrowfat-9417 I asked you. marrowfat-9417',
        'marrowfat-9417 Record when we counted the brushes. marrowfat-9417',
        'marrowfat-9417 The note is waiting for approval. marrowfat-9417',
      ],
    ],
  ]);
});

test.each([
  { from: 'the event of a task', text: 'marrowfat-9417 Sweep the studio. marrowfat-9417' },
  { from: 'the inbox of a task', text: 'marrowfat-9417 Use the studio clock. marrowfat-9417' },
])('it forgets a message that a thread shows from $from, and no other', async (row) => {
  const ctx = await setupTest();
  const nixie = await ctx.start();
  const before = await ctx.readThreads(nixie.you);

  const messageID = before.texts.find(([, text]) => text === row.text)?.[0];

  invariant(messageID !== undefined, 'a thread shows the message');

  const forgotten = await nixie.you.act('conversation.forget', { messageID });
  const after = await ctx.readThreads(nixie.you);

  expect({ kind: forgotten.kind, texts: after.texts }).toStrictEqual({
    kind: 'done',
    texts: before.texts.map(([id, text]) => [id, id === messageID ? null : text]),
  });
});

test('it refuses to forget the message of a task twice', async () => {
  const ctx = await setupTest();
  const nixie = await ctx.start();
  const shown = await ctx.readThreads(nixie.you);

  const messageID = shown.texts.find(
    ([, text]) => text === 'marrowfat-9417 Use the studio clock. marrowfat-9417',
  )?.[0];

  invariant(messageID !== undefined, 'a thread shows the message');

  await nixie.you.act('conversation.forget', { messageID });

  const again = await nixie.you.act('conversation.forget', { messageID });

  expect(again).toMatchObject({ kind: 'refused', refusal: { kind: 'already-forgotten' } });
});

test('it shows the words of a task on the card that asks to forget them', async () => {
  const ctx = await setupTest();
  const nixie = await ctx.start();
  const shown = await ctx.readThreads(nixie.you);

  const words = 'marrowfat-9417 Sweep the studio. marrowfat-9417';
  const messageID = shown.texts.find(([, text]) => text === words)?.[0];

  invariant(messageID !== undefined, 'a thread shows the message');

  const asked = await nixie.host
    .capability(nixie.actors.assistant, ['conversation.forget'])
    .act('conversation.forget', { messageID });

  const questions = await nixie.you.act('kernel.questions', { state: 'open' });

  invariant(questions.kind === 'done', () => JSON.stringify(questions));

  const cards = questions.value.flatMap((question) =>
    question.description.kind === 'drawn' &&
    question.description.value.sentence === 'Forget this message'
      ? [question.description.value.fields]
      : [],
  );

  expect({ kind: asked.kind, cards }).toStrictEqual({
    kind: 'asked',
    cards: [[{ label: 'Message', value: words }]],
  });
});

test('it inspects the request behind each reply that a task gave', async () => {
  const ctx = await setupTest();

  const reply = z.object({
    turnID: z.string(),
    requestID: z.string(),
    reply: z.object({ id: field.id('conversation.message') }),
  });

  const replies = ctx
    .readRows('agent_records')
    .filter(
      (row) =>
        row['kind'] === 'agent.message' &&
        row['erased'] === 0 &&
        String(row['thread_id']).startsWith('tasks/'),
    )
    .flatMap((row) => reply.safeParse(JSON.parse(String(row['clear_json']))).data ?? []);

  const nixie = await ctx.start();

  const inspected = await Promise.all(
    replies.map((one) => nixie.you.act('models.inspect-reply', { messageID: one.reply.id })),
  );

  expect(replies).toHaveLength(4);

  expect(inspected).toStrictEqual(
    replies.map((one) =>
      expect.objectContaining({
        kind: 'done',
        value: expect.objectContaining({ turnID: one.turnID, requestID: one.requestID }),
      }),
    ),
  );
});

test('it brings each quiet period to the thread that a task became, and its brief once', async () => {
  const ctx = await setupTest();

  const known = new Set(ctx.readRows('threads_messages').map((row) => row['message_id']));

  const target = ctx
    .readRows('threads_waits')
    .find((row) => row['trigger_name'] === 'conversation.quiet')?.['thread_id'];

  const started = await ctx.startManual();

  ctx.clock.advance(Date.parse('2026-03-02T20:00:00.000Z') - ctx.clock.now());

  await started.runWorker('timers.due-timers');

  ctx.clock.advance(24 * 60 * 60 * 1000);

  await started.runWorker('timers.due-timers');
  await started.host.stop({ graceMs: 0 });

  const delivered = ctx
    .readRows('threads_messages')
    .filter((row) => row['thread_id'] === target && !known.has(row['message_id']))
    .map((row) => row['type']);

  expect(delivered).toIncludeSameMembers([
    'conversation.inbox-imported-brief',
    'conversation.wentQuiet',
    'conversation.wentQuiet',
  ]);
});

test('it lists a start that could not become a thread', async () => {
  const ctx = await setupTest();

  await ctx.seedHeldStart('kiln-start');

  const nixie = await ctx.start();
  const listed = await nixie.you.actByName('threads.list-waits', {});

  invariant(listed.kind === 'done', () => JSON.stringify(listed));

  expect(listed.value).toIncludeAllMembers([
    {
      triggerID: 'kiln-start',
      threadID: null,
      on: null,
      match: null,
      canFire: false,
      heldReason: 'unavailable-time',
    },
  ]);
});
