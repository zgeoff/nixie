import { expect, onTestFinished, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTestConversation } from '@heynixie/conversation/test-utils';
import { openEventLog, openLocalKeyRing } from '@heynixie/events';
import { importEvents } from '@heynixie/events/import';
import type { Store } from '@heynixie/storage';
import { v1Conversation } from '@heynixie/v1-conversation';
import { runImport } from '@heynixie/v1-import';
import type { FeatureImporter } from '@heynixie/v1-import/extension';
import {
  buildV1Record,
  createKernelTestTarget,
  createV1Source,
  openTargetStore,
} from '@heynixie/v1-import/test-utils';
import type { V1SealedRecord } from '@heynixie/v1-import/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { buildLoopEvents } from './build-loop-events.ts';
import type { LoopPlan } from './types.ts';
import { v1Loop } from './v1-loop.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'v1-loop-import-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  // Each conversation the import and the test start, in order.
  const started: ReturnType<typeof createTestConversation>[] = [];

  const kernel = createKernelTestTarget({
    build: (actors) => {
      const built = createTestConversation({
        ownerID: actors.owner.id,
        assistantID: actors.assistant.id,
        replies: [{ text: 'Plant them too.' }],
      });

      started.push(built);

      return built;
    },
  });

  const targetPath = join(folder, 'v2', 'nixie.db');
  const targetKeyFile = join(folder, 'root.key');
  const keyRing = openLocalKeyRing(new Uint8Array(32).fill(3));

  mkdirSync(join(folder, 'v2'));
  writeFileSync(targetKeyFile, new Uint8Array(32).fill(3), { mode: 0o600 });

  const imported: { store: Store | null } = { store: null };

  // Opens the imported store once, since it takes a lock that a second open would meet.
  const openImported = async () => {
    if (imported.store !== null) {
      return imported.store;
    }

    const opened = await openTargetStore(targetPath);

    invariant(opened.kind === 'opened', 'the imported store opens');
    onTestFinished(() => opened.store.close());

    imported.store = opened.store;

    return opened.store;
  };

  return {
    // Imports a stopped synthetic v1 source, with these sealed records after its own, through the
    // general importer and the real kernel.
    importV1: async (records: readonly V1SealedRecord[], importers: readonly FeatureImporter[]) => {
      const files = await createV1Source(folder, {
        deploymentKeyText: Buffer.from(new Uint8Array(32).fill(7)).toString('base64'),
        withErasure: true,
        extraSealedRecords: records,
      });

      return runImport({ ...files, targetPath, targetKeyFile }, importers, kernel.target);
    },

    // The conversation's loop events as any reader of the imported store sees them.
    readLoopEvents: async () => {
      const store = await openImported();

      const log = openEventLog({
        keyRing,
        ids: { uuid: () => crypto.randomUUID() },
        projections: [],
        inMemory: [],
      });

      return store.withReadTransaction(async (tx) => {
        const events = await log.read(tx, { limit: 500 });

        const found = [];

        for (const event of events.filter((each) => each.subject.type === 'agent.thread')) {
          const opened = await log.readPayload(tx, event.eventID);

          found.push({
            kind: event.kind,
            atMs: event.atMs,
            clear: event.clear,
            references: event.references,
            payload: opened.kind === 'present' ? opened.payload : null,
          });
        }

        return found;
      });
    },

    // A loop importer whose run writes the events of this plan in place of what v1 holds, so verify
    // has to tell them apart from v1's records.
    misreadingImporter: (plan: LoopPlan): FeatureImporter => ({
      ...v1Loop(),
      run: async (_source, target) => {
        const records = buildLoopEvents(plan, {
          threadID: 'conversation',
          systemID: target.actors.systemID,
          newID: () => crypto.randomUUID(),
        });

        await target.write((tx, log) => importEvents(tx, log, records));

        return { counts: {}, excluded: [], accounted: {} };
      },
    }),

    // Starts the imported store, posts one message as its owner, and returns every request the model
    // got since the start.
    postToConversation: async (text: string) => {
      const store = await openImported();

      const opened = await kernel.startImported(
        { ...store, close: () => Promise.resolve() },
        keyRing,
      );

      invariant(opened.kind === 'started', `the imported store starts: ${JSON.stringify(opened)}`);
      onTestFinished(() => opened.host.stop({ graceMs: 0 }));

      const owner = opened.host.actors.get('owner');

      invariant(owner !== undefined, 'the owner actor is kept');

      const posted = await opened.host
        .capability(owner, ['conversation.post'])
        .actByName('conversation.post', { text });

      invariant(posted.kind === 'done', `the message arrives: ${JSON.stringify(posted)}`);

      const requests = started.at(-1)?.requests ?? [];

      await waitFor(() => {
        expect(requests).not.toBeEmpty();
      });

      return requests;
    },

    // Starts the imported store and forgets one conversation message as its owner.
    forgetMessage: async (messageID: string) => {
      const store = await openImported();

      const running = await kernel.startImported(
        { ...store, close: () => Promise.resolve() },
        keyRing,
      );

      invariant(
        running.kind === 'started',
        `the imported store starts: ${JSON.stringify(running)}`,
      );

      const owner = running.host.actors.get('owner');

      invariant(owner !== undefined, 'the owner actor is kept');

      const forgot = await running.host
        .capability(owner, ['conversation.forget'])
        .actByName('conversation.forget', { messageID });

      await running.host.stop({ graceMs: 0 });

      return forgot;
    },
  };
}

test("it carries v1's newest summary and both cursors into the loop, the summary copying its v1 record", async () => {
  const ctx = setupTest();

  await ctx.importV1(
    [
      {
        record: buildV1Record({ sequence: 6, kind: 'model.reply', parent: 2 }),
        keyID: 'a1c3e5f7-1b2d-4e6f-8a0b-2c4d6e8f0a12',
        content: '{"text":"Plant them in October."}',
      },
      {
        record: buildV1Record({
          sequence: 7,
          kind: 'model.session_summarized',
          payload: '{"throughSequence":6}',
        }),
        keyID: 'b2d4f6a8-2c3e-4f70-9b1c-3d5e7f9a1b23',
        content: '{"text":"Robin plants tulips in October."}',
      },
      {
        record: buildV1Record({ sequence: 8, kind: 'owner_message', contentSource: 'owner' }),
        keyID: 'c3e5a7b9-3d4f-4a81-8c2d-4e6f8a0b2c34',
        content: '{"text":"And the daffodils?"}',
      },
    ],
    [v1Conversation(), v1Loop()],
  );

  const events = await ctx.readLoopEvents();

  expect(events).toStrictEqual([
    {
      kind: 'agent.cursor',
      atMs: 7000,
      clear: { messageID: 'a1c3e5f7-1b2d-4e6f-8a0b-2c4d6e8f0a12' },
      references: [],
      payload: {},
    },
    {
      kind: 'agent.compacted',
      atMs: 7000,
      clear: { turnID: null, requestID: null, zone: null },
      references: [
        {
          role: 'copied-from',
          target: { type: 'event', id: 'b2d4f6a8-2c3e-4f70-9b1c-3d5e7f9a1b23' },
        },
      ],
      payload: { summary: 'Robin plants tulips in October.' },
    },
    {
      kind: 'agent.cursor',
      atMs: 8000,
      clear: { messageID: 'c3e5a7b9-3d4f-4a81-8c2d-4e6f8a0b2c34' },
      references: [],
      payload: {},
    },
    { kind: 'agent.cleared', atMs: 8000, clear: { reason: 'import' }, references: [], payload: {} },
  ]);
});

test('it imports and verifies the loop through the history writer onto the kernel', async () => {
  const ctx = setupTest();

  const outcome = await ctx.importV1(
    [
      {
        record: buildV1Record({ sequence: 6, kind: 'model.reply', parent: 2 }),
        keyID: 'a1c3e5f7-1b2d-4e6f-8a0b-2c4d6e8f0a12',
        content: '{"text":"Plant them in October."}',
      },
      {
        record: buildV1Record({
          sequence: 7,
          kind: 'model.session_summarized',
          payload: '{"throughSequence":6}',
        }),
        keyID: 'b2d4f6a8-2c3e-4f70-9b1c-3d5e7f9a1b23',
        content: '{"text":"Robin plants tulips in October."}',
      },
      {
        record: buildV1Record({ sequence: 8, kind: 'owner_message', contentSource: 'owner' }),
        keyID: 'c3e5a7b9-3d4f-4a81-8c2d-4e6f8a0b2c34',
        content: '{"text":"And the daffodils?"}',
      },
    ],
    [v1Conversation(), v1Loop()],
  );

  expect(outcome).toMatchObject({
    kind: 'imported',
    manifest: { counts: { 'agent.summaries': 1, 'agent.cursors': 2 } },
  });
});

test.each([
  {
    title: 'a cursor on the wrong message',
    plan: {
      summary: {
        text: 'Robin plants tulips in October.',
        atMs: 7000,
        throughMessageID: '6f1d3a52-6a4e-4a8b-9a63-0d6c1e7f2b10',
        eventID: 'b2d4f6a8-2c3e-4f70-9b1c-3d5e7f9a1b23',
      },
      last: { messageID: 'c3e5a7b9-3d4f-4a81-8c2d-4e6f8a0b2c34', atMs: 8000 },
    },
    detail: "loop event 1 of 4: agent.cursor has another clear than v1's records give",
  },
  {
    title: 'the wrong summary text',
    plan: {
      summary: {
        text: 'Robin plants roses.',
        atMs: 7000,
        throughMessageID: 'a1c3e5f7-1b2d-4e6f-8a0b-2c4d6e8f0a12',
        eventID: 'b2d4f6a8-2c3e-4f70-9b1c-3d5e7f9a1b23',
      },
      last: { messageID: 'c3e5a7b9-3d4f-4a81-8c2d-4e6f8a0b2c34', atMs: 8000 },
    },
    detail: "loop event 2 of 4: agent.compacted has another payload than v1's records give",
  },
  {
    title: 'a summary the reader never found in the history',
    plan: {
      summary: null,
      last: { messageID: 'c3e5a7b9-3d4f-4a81-8c2d-4e6f8a0b2c34', atMs: 8000 },
    },
    detail: 'loop event 3 of 4: expected agent.cursor, found none',
  },
  {
    title: 'no loop events at all',
    plan: { summary: null, last: null },
    detail: 'loop event 1 of 4: expected agent.cursor, found none',
  },
])('it refuses an import whose loop holds $title', async (row) => {
  const ctx = setupTest();

  const outcome = await ctx.importV1(
    [
      {
        record: buildV1Record({ sequence: 6, kind: 'model.reply', parent: 2 }),
        keyID: 'a1c3e5f7-1b2d-4e6f-8a0b-2c4d6e8f0a12',
        content: '{"text":"Plant them in October."}',
      },
      {
        record: buildV1Record({
          sequence: 7,
          kind: 'model.session_summarized',
          payload: '{"throughSequence":6}',
        }),
        keyID: 'b2d4f6a8-2c3e-4f70-9b1c-3d5e7f9a1b23',
        content: '{"text":"Robin plants tulips in October."}',
      },
      {
        record: buildV1Record({ sequence: 8, kind: 'owner_message', contentSource: 'owner' }),
        keyID: 'c3e5a7b9-3d4f-4a81-8c2d-4e6f8a0b2c34',
        content: '{"text":"And the daffodils?"}',
      },
    ],
    [v1Conversation(), ctx.misreadingImporter(row.plan)],
  );

  expect(outcome).toMatchObject({
    kind: 'refused',
    refusals: expect.arrayContaining([{ code: 'verify-failed', detail: row.detail }]),
  });
});

test('it verifies the import when the conversion window posts a conversation message', async () => {
  const ctx = setupTest();

  const poster: FeatureImporter = {
    name: 'poster',
    tables: [],
    check: () => Promise.resolve([]),
    run: () => Promise.resolve({ counts: {}, excluded: [], accounted: {} }),
    convert: async (_source, session) => {
      await session.act('owner', 'conversation.post', { text: 'Posted while converting.' });

      return { applied: [], pending: [], unrepresentable: [] };
    },
    verify: () => Promise.resolve([]),
  };

  const outcome = await ctx.importV1(
    [
      {
        record: buildV1Record({ sequence: 6, kind: 'model.reply', parent: 2 }),
        keyID: 'a1c3e5f7-1b2d-4e6f-8a0b-2c4d6e8f0a12',
        content: '{"text":"Plant them in October."}',
      },
      {
        record: buildV1Record({
          sequence: 7,
          kind: 'model.session_summarized',
          payload: '{"throughSequence":6}',
        }),
        keyID: 'b2d4f6a8-2c3e-4f70-9b1c-3d5e7f9a1b23',
        content: '{"text":"Robin plants tulips in October."}',
      },
      {
        record: buildV1Record({ sequence: 8, kind: 'owner_message', contentSource: 'owner' }),
        keyID: 'c3e5a7b9-3d4f-4a81-8c2d-4e6f8a0b2c34',
        content: '{"text":"And the daffodils?"}',
      },
    ],
    [v1Conversation(), v1Loop(), poster],
  );

  expect(outcome).toMatchObject({ kind: 'imported' });
});

test('it keeps the imported summary when the owner forgets a message it covers', async () => {
  const ctx = setupTest();

  await ctx.importV1(
    [
      {
        record: buildV1Record({ sequence: 6, kind: 'model.reply', parent: 2 }),
        keyID: 'a1c3e5f7-1b2d-4e6f-8a0b-2c4d6e8f0a12',
        content: '{"text":"Plant them in October."}',
      },
      {
        record: buildV1Record({
          sequence: 7,
          kind: 'model.session_summarized',
          payload: '{"throughSequence":6}',
        }),
        keyID: 'b2d4f6a8-2c3e-4f70-9b1c-3d5e7f9a1b23',
        content: '{"text":"Robin plants tulips in October."}',
      },
      {
        record: buildV1Record({ sequence: 8, kind: 'owner_message', contentSource: 'owner' }),
        keyID: 'c3e5a7b9-3d4f-4a81-8c2d-4e6f8a0b2c34',
        content: '{"text":"And the daffodils?"}',
      },
    ],
    [v1Conversation(), v1Loop()],
  );

  await ctx.forgetMessage('a1c3e5f7-1b2d-4e6f-8a0b-2c4d6e8f0a12');

  const events = await ctx.readLoopEvents();

  expect(events.find((event) => event.kind === 'agent.compacted')?.payload).toStrictEqual({
    summary: 'Robin plants tulips in October.',
  });
});

test("it starts the first turn from v1's summary and the messages after it, and answers none of them", async () => {
  const ctx = setupTest();

  await ctx.importV1(
    [
      {
        record: buildV1Record({ sequence: 6, kind: 'model.reply', parent: 2 }),
        keyID: 'a1c3e5f7-1b2d-4e6f-8a0b-2c4d6e8f0a12',
        content: '{"text":"Plant them in October."}',
      },
      {
        record: buildV1Record({
          sequence: 7,
          kind: 'model.session_summarized',
          payload: '{"throughSequence":6}',
        }),
        keyID: 'b2d4f6a8-2c3e-4f70-9b1c-3d5e7f9a1b23',
        content: '{"text":"Robin plants tulips in October."}',
      },
      {
        record: buildV1Record({ sequence: 8, kind: 'owner_message', contentSource: 'owner' }),
        keyID: 'c3e5a7b9-3d4f-4a81-8c2d-4e6f8a0b2c34',
        content: '{"text":"And the daffodils?"}',
      },
    ],
    [v1Conversation(), v1Loop()],
  );

  const requests = await ctx.postToConversation('Is it too late?');

  const words = JSON.stringify(requests[0]?.messages);

  expect({
    requests: requests.length,
    hasSummary: words.includes('Robin plants tulips in October.'),
    hasLater: words.includes('And the daffodils?'),
    hasNew: words.includes('Is it too late?'),
    hasCovered: words.includes('Plant them in October.'),
  }).toStrictEqual({
    requests: 1,
    hasSummary: true,
    hasLater: true,
    hasNew: true,
    hasCovered: false,
  });
});
