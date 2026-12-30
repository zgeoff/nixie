import { expect, test } from 'bun:test';
import { defineFeature } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { search } from '@heynixie/search';
import { buildFakeEncoderSession, buildFakeKeywordIndex } from '@heynixie/search/test-utils';
import { z } from 'zod';
import { THREADS_MIGRATIONS } from '../schema/threads-migrations.ts';
import { THREADS_PROJECTION } from '../state/threads-projection.ts';
import type { ThreadsTables } from '../types.ts';
import { buildReadRecord } from './build-read-record.ts';
import { RECORD_SEARCH } from './record-search.ts';
import type { OrdinaryRecordPlace, OrdinaryRecordThread } from './types.ts';

async function setupTest() {
  const encoder = buildFakeEncoderSession({ meanings: { apricot: 1, orchard: 1, cedar: 2 } });

  const service = search.create({
    openKeywordIndex: buildFakeKeywordIndex,
    encoder: { id: 'fake-1', open: () => Promise.resolve(encoder) },
    report: () => {},
  });

  const kit = defineFeature<ThreadsTables>()({
    name: 'threads',
    subjects: {
      thread: { shortIDPrefix: 'thr', forget: 'never' },
      message: { shortIDPrefix: 'msg', forget: 'plain' },
      wait: { shortIDPrefix: 'wai', forget: 'plain' },
      restore: { shortIDPrefix: 'rst', forget: 'never' },
    },
    migrations: THREADS_MIGRATIONS,
    uses: { legacy: search.use(RECORD_SEARCH) },
  });

  const journal = defineFeature<object>()({
    name: 'journal',
    subjects: {
      post: { shortIDPrefix: 'pst', forget: 'plain' },
      profile: { shortIDPrefix: 'agt', forget: 'never' },
      turn: { shortIDPrefix: 'trn', forget: 'never' },
    },
    migrations: [],
    uses: {
      canonical: search.use({
        name: 'canonical',
        keepsFunctionWords: true,
        declarations: [
          {
            kind: 'journal.posted',
            keywords: (payload) => z.string().safeParse(payload['text']).data ?? null,
            vectors: (payload) => z.string().safeParse(payload['text']).data ?? null,
          },
        ],
      }),
    },
  });

  const places: OrdinaryRecordPlace[] = [];

  const threads = new Map<string, OrdinaryRecordThread & { readonly agents: readonly string[] }>();
  const events = new Map<string, string>();

  const pastedSpan = z.object({ start: z.number(), end: z.number(), source: z.literal('pasted') });

  const words = z.object({
    text: z.string(),
    fileIDs: z.array(z.string()).exactOptional(),
    pasted: z.array(pastedSpan).exactOptional(),
  });

  const readThread = kit.readPort((_, inboxID: string) => {
    const threadID = threads.has(inboxID) ? inboxID : null;

    return Promise.resolve(threadID);
  });

  const read = kit.operation(
    buildReadRecord(
      kit.uses.legacy,
      () => ['threads.text'],
      (value) => value.replaceAll('ancient-key', '[hidden]'),
      {
        threadType: 'threads.thread',
        messageType: 'journal.post',
        participant: {
          field: 'agentID',
          subjectType: 'journal.profile',
          filterDescription: 'Read threads this agent takes part in.',
        },
        search: journal.uses.canonical,
        readThread,
        readPlaces: (_, query) => {
          const selected = [...threads.values()].filter(
            (thread) =>
              (query.threadID === undefined || thread.threadID === query.threadID) &&
              (query.participantID === undefined || thread.agents.includes(query.participantID)),
          );

          const unknown = query.threadID !== undefined && !threads.has(query.threadID);
          const scope = unknown ? null : { threads: selected, places };

          return Promise.resolve(scope);
        },
        readTexts: journal.readPort(async (tx, ids) => {
          const eventIDs = ids.flatMap((id) => {
            const eventID = events.get(id);

            return eventID === undefined ? [] : [eventID];
          });

          const payloads = await tx.readPayloads(eventIDs);

          return new Map(
            ids.map((id) => {
              const opened = payloads.get(events.get(id) ?? '');

              const parsed =
                opened?.kind === 'present' ? words.safeParse(opened.payload).data : null;

              return [id, parsed ?? null];
            }),
          );
        }),
      },
    ),
  );

  const feature = kit.feature({
    operations: { 'threads.read': read },
    projections: [THREADS_PROJECTION],
  });

  const journalFeature = journal.feature({ operations: {} });

  const host = await startTestHost({ features: [feature, journalFeature], services: [service] });

  return {
    addThread: (
      threadID: string,
      agentID: string,
      legacyInboxes: OrdinaryRecordThread['legacyInboxes'] = [],
    ) => {
      threads.set(threadID, { threadID, legacyInboxes, agents: [agentID] });
    },
    addMessage: (
      place: Omit<Extract<OrdinaryRecordPlace, { kind: 'message' }>, 'messageID' | 'seq' | 'atMs'>,
      value: z.input<typeof words>,
    ) =>
      host.write(journalFeature, async (tx) => {
        const subject = tx.newSubject('journal.post');

        const event = await tx.append({
          kind: 'journal.posted',
          subject,
          clear: {},
          payload: value,
        });

        places.push({ ...place, messageID: subject.id, seq: event.seq, atMs: event.atMs });
        events.set(subject.id, event.eventID);

        return subject.id;
      }),
    addLegacyReply: (inboxID: string, text: string) =>
      host.write(feature, async (tx) => {
        const subject = tx.newSubject('threads.message');

        await tx.append({
          kind: 'threads.said',
          subject,
          clear: { threadID: inboxID, sender: 'desk' },
          payload: { value: { text } },
        });

        return subject.id;
      }),
    forgetLegacyReply: (id: string) =>
      host.write(feature, (tx) => tx.forget({ type: 'threads.message', id })),
    addFailure: (
      place: Omit<Extract<OrdinaryRecordPlace, { kind: 'failed-turn' }>, 'seq' | 'atMs'>,
    ) =>
      host.write(feature, async (tx) => {
        const seq = await tx.readHeadSeq();

        places.push({ ...place, seq: seq + 1, atMs: tx.nowMs });
      }),
    encode: async () => {
      await host.runWorker('search.journal-encode-search-canonical');
      await host.runWorker('search.journal-encode-search-canonical');
    },
    read: (input: unknown) =>
      host
        .capability(['threads.read'], {
          cause: [{ type: 'threads.thread', id: 'studio' }],
        })
        .actByName('threads.read', input),
  };
}

test('it searches ordinary threads without a membership in the target and keeps the public thread IDs', async () => {
  const ctx = await setupTest();

  ctx.addThread('studio', 'fern', [{ inboxID: 'first-inbox', participantID: 'fern' }]);
  ctx.addThread('orchard', 'linden');

  const legacy = await ctx.addLegacyReply('first-inbox', 'buy a cedar after lunch');

  const canonical = await ctx.addMessage(
    { kind: 'message', threadID: 'orchard', who: 'assistant', sentBy: { agentID: 'linden' } },
    { text: 'plant a cedar after lunch' },
  );

  await ctx.addMessage(
    { kind: 'message', threadID: 'private', who: 'user' },
    { text: 'cedar lunch' },
  );

  const result = await ctx.read({ query: 'cedar after' });

  expect(result).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: {
      entries: [
        {
          threadID: 'orchard',
          messageID: canonical,
          who: 'assistant',
          sentBy: { agentID: 'linden' },
          atMs: expect.any(Number),
          text: 'plant a cedar after lunch',
          isCut: false,
        },
        {
          threadID: 'studio',
          messageID: legacy,
          who: 'assistant',
          sentBy: { agentID: 'fern' },
          atMs: expect.any(Number),
          text: 'buy a cedar after lunch',
          isCut: false,
        },
      ],
      next: null,
    },
    sources: [
      { type: 'journal.post', id: canonical },
      { type: 'threads.message', id: legacy },
    ],
  });
});

test('it limits a search by meaning to threads the named agent takes part in', async () => {
  const ctx = await setupTest();

  ctx.addThread('market', 'linden');
  ctx.addThread('studio', 'fern');

  const selected = await ctx.addMessage(
    { kind: 'message', threadID: 'market', who: 'user' },
    { text: 'apricot from the market' },
  );

  await ctx.addMessage(
    { kind: 'message', threadID: 'studio', who: 'user' },
    { text: 'apricot from the shop' },
  );

  await ctx.encode();

  const result = await ctx.read({ about: 'orchard', agentID: 'linden' });

  expect(result).toMatchObject({
    kind: 'done',
    value: { entries: [{ messageID: selected, threadID: 'market' }], next: null },
  });
});

test('it refuses an exact message outside ordinary threads', async () => {
  const ctx = await setupTest();

  const messageID = await ctx.addMessage(
    { kind: 'message', threadID: 'private', who: 'user' },
    { text: 'cedar bench' },
  );

  const result = await ctx.read({ messageID });

  expect(result).toMatchObject({ kind: 'refused', refusal: { kind: 'unknown-message' } });
});

test('it reads an exact ordinary message with its paste spans and file IDs', async () => {
  const ctx = await setupTest();

  ctx.addThread('market', 'linden');

  const messageID = await ctx.addMessage(
    { kind: 'message', threadID: 'market', who: 'user' },
    {
      text: 'cedar bench',
      pasted: [{ start: 0, end: 5, source: 'pasted' }],
      fileIDs: ['photo'],
    },
  );

  const result = await ctx.read({ messageID });

  expect(result).toMatchObject({
    kind: 'done',
    value: {
      entries: [
        {
          messageID,
          text: 'cedar bench',
          pasted: [{ start: 0, end: 5, source: 'pasted' }],
          fileIDs: ['photo'],
        },
      ],
      next: null,
    },
  });
});

test('it shows a failed turn in order with its author and a scrubbed reason', async () => {
  const ctx = await setupTest();

  ctx.addThread('studio', 'fern');

  const messageID = await ctx.addMessage(
    { kind: 'message', threadID: 'studio', who: 'user' },
    { text: 'find a bench' },
  );

  await ctx.addFailure({
    kind: 'failed-turn',
    threadID: 'studio',
    turnID: 'turn-1',
    participantID: 'fern',
    failure: 'provider refused ancient-key',
  });

  const result = await ctx.read({});

  expect(result).toMatchObject({
    kind: 'done',
    value: {
      entries: [
        { messageID, text: 'find a bench' },
        {
          kind: 'failed-turn',
          threadID: 'studio',
          turnID: 'turn-1',
          agentID: 'fern',
          failure: 'provider refused [hidden]',
        },
      ],
      next: null,
    },
  });
});

test('it requires a search or thread beside an agent filter', async () => {
  const ctx = await setupTest();
  const result = await ctx.read({ agentID: 'fern' });

  expect(result).toMatchObject({ kind: 'invalid', issues: [{ path: ['agentID'] }] });
});

test('it opens a mirrored reply by its old ID without returning forgotten words', async () => {
  const ctx = await setupTest();

  ctx.addThread('studio', 'fern', [{ inboxID: 'first-inbox', participantID: 'fern' }]);

  const original = await ctx.addLegacyReply('first-inbox', 'buy the carved bench');

  const messageID = await ctx.addMessage(
    {
      kind: 'message',
      threadID: 'studio',
      who: 'assistant',
      sentBy: { agentID: 'fern' },
      sourceMessageID: original,
    },
    { text: 'buy the carved bench' },
  );

  await ctx.forgetLegacyReply(original);

  const result = await ctx.read({ messageID: original });

  expect(result).toMatchObject({
    kind: 'done',
    value: { entries: [{ messageID, text: null }], next: null },
  });
});
