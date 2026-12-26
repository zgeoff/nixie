import { expect, onTestFinished, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTestConversation } from '@heynixie/conversation/test-utils';
import type { JsonObject, Reference } from '@heynixie/events';
import { openEventLog, openLocalKeyRing } from '@heynixie/events';
import { importEvents } from '@heynixie/events/import';
import { seedStaleProjections } from '@heynixie/events/test-utils';
import { createStoreStorage, files } from '@heynixie/files';
import { buildWAVBytes, encodeTestPicture, readStoredFiles } from '@heynixie/files/test-utils';
import { allowAll, field, listOwnerSchemas, openInstallation, startHost } from '@heynixie/kernel';
import type { ScrubPayload } from '@heynixie/kernel';
import {
  activateImport,
  buildTestCapabilities,
  createTestIDs,
  manualClock,
  stageImport,
  waitForQuiet,
} from '@heynixie/kernel/test-utils';
import { createTestStore } from '@heynixie/storage/test-utils';
import { THREAD_KINDS, THREAD_SUBJECT_TYPE } from '@heynixie/threads/import';
import type { OpenedClear } from '@heynixie/threads/import';
import { runImport } from '@heynixie/v1-import';
import type { StagedStore, V1Source } from '@heynixie/v1-import/extension';
import {
  buildV1Record,
  createKernelTestTarget,
  createV1Source,
  openTargetStore,
} from '@heynixie/v1-import/test-utils';
import type { V1SealedRecord } from '@heynixie/v1-import/test-utils';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { v1Conversation } from './v1-conversation.ts';

interface HistoryRecord {
  readonly eventID: string;
  readonly atMs: number;
  readonly actor: 'owner' | 'assistant' | 'system';
  readonly kind: string;
  readonly thread: string;
  readonly references?: readonly Reference[];
  readonly content:
    | {
        readonly kind: 'present';
        readonly payload: JsonObject;
        readonly attachments?: readonly Uint8Array[];
      }
    | { readonly kind: 'erased'; readonly erasedAtMs: number }
    | { readonly kind: 'gone'; readonly keyGone: 'lost' | 'discarded' };
}

async function setupTest() {
  const built = createTestConversation({
    ownerID: 'owner-1',
    assistantID: 'assistant-1',
    replies: [{ text: 'Good morning.' }],
  });

  const features = built.features;

  const store = await createTestStore(
    listOwnerSchemas([...features, ...built.services.flatMap((service) => service.owner ?? [])]),
  );

  const filesService = files.create({
    storage: createStoreStorage(store),
    userID: 'owner-1',
    threadType: 'threads.thread',
    scrubBytes: (bytes) => bytes,
    uploads: [],
  });

  const services = [...built.services, filesService];
  const keyRing = openLocalKeyRing(Uint8Array.from({ length: 32 }, (_, index) => index + 7));

  const log = openEventLog({
    keyRing,
    ids: { uuid: () => crypto.randomUUID() },
    projections: [],
    inMemory: [],
  });

  const ids = createTestIDs();
  const clock = manualClock(1_800_000_000_000);
  const owner = { role: 'owner', id: 'owner-1', label: 'Owner' };

  const assistant = {
    role: 'assistant',
    id: 'assistant-1',
    label: 'Assistant',
  };

  const kept = { ...store, close: () => Promise.resolve() };
  const opening = { keyRing, clock, ids, roles: { owner: 'Owner', assistant: 'Assistant' } };

  const plan = {
    features,
    services,
    capabilities: buildTestCapabilities(features, services),
    policy: allowAll,
    policyTimeoutMs: 5000,
    yourActorID: owner.id,
    whenUnknown: { read: 'fail' as const, change: 'ask' as const },
    scrubText: (text: string) => text,
    scrubPayload: (event: Parameters<ScrubPayload>[0]) => event.payload,
    outbox: () => Promise.resolve({ kind: 'delivered' as const }),
    log: () => {},
  };

  // Stages the store as the import does, so the first start finds an imported installation.
  const staged = await stageImport(kept, {
    ...opening,
    features: plan.features,
    services: plan.services,
    importedActors: [owner, assistant],
  });

  invariant(staged.kind === 'staged', `the store stages: ${JSON.stringify(staged)}`);

  const actorIDs = { owner: owner.id, assistant: assistant.id, system: 'system/history' };

  const source: V1Source = {
    head: { recordedAtMs: 0 },
    all: () => {
      throw new Error('the conversation importer reads no v1 table');
    },
    get: () => {
      throw new Error('the conversation importer reads no v1 table');
    },
    openSealed: () => {
      throw new Error('the conversation importer opens no sealed value of its own');
    },
    openKept: () => {
      throw new Error('the conversation importer opens nothing of the vault');
    },
  };

  const target: StagedStore = {
    write: (work) => store.withWriteTransaction((tx) => work(tx, log)),
    read: (work) => store.withReadTransaction((tx) => work(tx, log)),
    eventIDOf: () => {
      throw new Error('the conversation importer names no v1 sequence');
    },
    fingerprint: () => '',
    files: createStoreStorage(store),
    actors: { ownerID: owner.id, assistantID: assistant.id, systemID: actorIDs.system },
  };

  return {
    owner,
    requests: built.requests,

    // Imports a stopped synthetic v1 source through the general importer and the real kernel, with
    // this importer only, then starts the store and reads the conversation as its owner.
    importV1Source: async (extraSealedRecords: readonly V1SealedRecord[] = []) => {
      const folder = mkdtempSync(join(tmpdir(), 'v1-conversation-import-'));

      onTestFinished(() => {
        rmSync(folder, { recursive: true, force: true });
      });

      const v1Files = await createV1Source(folder, {
        deploymentKeyText: Buffer.from(new Uint8Array(32).fill(7)).toString('base64'),
        withErasure: true,
        extraSealedRecords: [
          {
            record: buildV1Record({ sequence: 6, kind: 'model.reply', parent: 2 }),
            keyID: '5a7c1e93-2b4d-4f68-9e0a-3c8d1b6f2e47',
            content: '{"text":"SYNTH-reply"}',
          },
          {
            record: buildV1Record({
              sequence: 7,
              kind: 'task_message',
              payload: '{"kind":"message"}',
            }),
            keyID: '9e2b4c71-6d3a-4b85-a1f0-7c5e2d9b8a36',
            content: '{"body":"SYNTH-task-note"}',
          },
          ...extraSealedRecords,
        ],
      });

      const targetKeyFile = join(folder, 'root.key');

      mkdirSync(join(folder, 'v2'));
      writeFileSync(targetKeyFile, new Uint8Array(32).fill(3), { mode: 0o600 });

      const kernel = createKernelTestTarget({
        build: (actors) => {
          const conversation = createTestConversation({
            ownerID: actors.owner.id,
            assistantID: actors.assistant.id,
          });

          // The import opens the store itself, so this service reads no bytes.
          const storeless = files.create({
            storage: null,
            userID: actors.owner.id,
            threadType: 'threads.thread',
            scrubBytes: (bytes) => bytes,
            uploads: [],
          });

          return { ...conversation, services: [...conversation.services, storeless] };
        },
      });

      const targetPath = join(folder, 'v2', 'nixie.db');

      const outcome = await runImport(
        { ...v1Files, targetPath, targetKeyFile },
        [v1Conversation()],
        kernel.target,
      );

      const opened = await openTargetStore(targetPath);

      invariant(opened.kind === 'opened', 'the imported store opens');

      const imported = opened.store;

      const started = await kernel.startImported(
        { ...imported, close: () => Promise.resolve() },
        openLocalKeyRing(new Uint8Array(32).fill(3)),
      );

      invariant(
        started.kind === 'started',
        `the imported store starts: ${JSON.stringify(started)}`,
      );

      onTestFinished(async () => {
        await started.host.stop({ graceMs: 0 });
        await imported.close();
      });

      const importedOwner = started.host.actors.get('owner');

      invariant(importedOwner !== undefined, 'the owner is kept');

      const read = await started.host
        .capability(importedOwner, ['conversation.read'])
        .actByName('conversation.read', { limit: 50 });

      return { outcome, read, ownerID: importedOwner.id };
    },

    // Writes each record as the general importer writes v1 history, runs the conversation importer's
    // run and verify, and activates the import, as its last step does.
    // Another importer opens a thread for each task in keptOpenIDs before the verify.
    importV1: async (records: readonly HistoryRecord[], ...keptOpenIDs: readonly string[]) => {
      await store.withWriteTransaction(async (tx) => {
        await log.bindKeyRing(tx);

        const imported = await importEvents(
          tx,
          log,
          records.map((record, index) => ({
            eventID: record.eventID,
            seq: index + 1,
            clear: {
              v1: {
                sequence: index + 1,
                kind: record.kind,
                ...(record.content.kind === 'gone' ? { keyGone: record.content.keyGone } : {}),
              },
            },
            atMs: record.atMs,
            actorID: actorIDs[record.actor],
            kind: record.kind.startsWith('memory.') ? record.kind : `history.${record.kind}`,
            subject: record.kind.startsWith('memory.')
              ? { type: 'memory.item', id: record.thread }
              : { type: 'history.thread', id: record.thread },
            references: record.references ?? [],
            content: match(record.content)
              .with({ kind: 'gone' }, () => ({ kind: 'erased' as const, erasedAtMs: null }))
              .with({ kind: 'erased' }, (erased) => erased)
              .with({ kind: 'present' }, (present) => ({
                kind: 'present' as const,
                payload: present.payload,
                attachments: (present.attachments ?? []).map((bytes, position) => ({
                  attachmentID: `${record.eventID}:${String(position)}`,
                  bytes,
                })),
              }))
              .exhaustive(),
          })),
        );

        invariant(imported.kind === 'imported', `the history imports: ${JSON.stringify(imported)}`);
      });

      const importer = v1Conversation();

      const report = await importer.run(source, target);

      const openedClear = {
        feature: 'tasks',
        kind: 'task',
        cause: [],
        startedBy: null,
        withheld: [],
        inheritedUses: [],
      } satisfies OpenedClear;

      const opened = await store.withWriteTransaction((tx) =>
        importEvents(
          tx,
          log,
          keptOpenIDs.map((taskID) => ({
            eventID: crypto.randomUUID(),
            atMs: 1_700_000_000_000,
            actorID: actorIDs.system,
            kind: THREAD_KINDS.opened,
            subject: { type: THREAD_SUBJECT_TYPE, id: taskID },
            clear: openedClear,
            content: { kind: 'present' as const, payload: {} },
          })),
        ),
      );

      invariant(opened.kind === 'imported', `the tasks open: ${JSON.stringify(opened)}`);

      const mismatches = await importer.verify(source, target);

      await activateImport(
        {
          store,
          clock,
          actors: [
            { role: 'owner', label: 'Owner' },
            { role: 'assistant', label: 'Assistant' },
          ],
        },
        { sourceFingerprint: 'synthetic', manifest: {} },
      );

      return { report, mismatches };
    },
    staleProjections: () => seedStaleProjections(store),
    startHost: async () => {
      const installation = await openInstallation(kept, {
        ...opening,
        rootKeyTexts: [],
        beforeUpgrade: null,
        endUpgrade: null,
      });

      invariant(installation.kind === 'opened', `opens: ${JSON.stringify(installation)}`);

      const started = await startHost(installation, plan);

      invariant(
        started.kind === 'started',
        `the imported store starts: ${JSON.stringify(started)}`,
      );

      const host = started.host;

      onTestFinished(() => host.stop({ graceMs: 0 }));

      return {
        stop: () => host.stop({ graceMs: 0 }),
        readShortID: (messageID: string) =>
          host.shortIDs.readShortID({ type: 'threads.message', id: messageID }),
        owner: host.capability(owner, [
          'conversation.read',
          'conversation.forget',
          'conversation.post',
          'files.list',
          'files.open',
          'kernel.forget',
        ]),

        // The files a message shows in the conversation.
        readMessageFiles: async (messageID: string) => {
          const read = await host
            .capability(owner, ['conversation.read'])
            .act('conversation.read', { messageID: field.id('threads.message').parse(messageID) });

          invariant(read.kind === 'done', 'the owner reads the conversation');

          const [message] = read.value;

          return message?.state === 'present' ? (message.files ?? []) : [];
        },

        // The value a delivered message holds, with the spans that conversation.read leaves out.
        readMessageValue: (messageID: string) =>
          store.withReadTransaction(async (tx) => {
            const [event] = await log.read(tx, {
              subject: { type: 'threads.message', id: messageID },
            });

            const read = await log.readPayload(tx, event?.eventID ?? '');

            return read.kind === 'present' ? read.payload['value'] : null;
          }),
        readFile: (fileID: string) => filesService.web.readOpened(fileID),
        readStoredFiles: () => readStoredFiles(store),
        readPayloadStates: () =>
          store.withReadTransaction(async (tx) => {
            const events = await log.read(tx, { limit: 500 });

            return new Map(events.map((event) => [event.eventID, event.payload.kind] as const));
          }),
        readSessionCopies: () =>
          store.withReadTransaction(async (tx) => {
            const events = await log.read(tx, { limit: 500 });

            const opened = events.find((event) => event.kind === 'threads.opened');

            return opened?.references.map((reference) => reference.target.id) ?? [];
          }),
      };
    },
  };
}

test('it imports the turns of the v1 conversation in order, with their authors, short IDs and the turns v1 forgot', async () => {
  const ctx = await setupTest();

  await ctx.importV1([
    {
      eventID: '0b4f2c1e-8a6d-4e3b-9f21-1c7d5e9a0b01',
      atMs: 1_700_000_000_000,
      actor: 'owner',
      kind: 'owner_message',
      thread: 'conversation',
      content: {
        kind: 'present',
        payload: { fields: { text: 'Is the shed locked?' }, payload: {} },
      },
    },
    {
      eventID: '0b4f2c1e-8a6d-4e3b-9f21-1c7d5e9a0b02',
      atMs: 1_700_000_100_000,
      actor: 'assistant',
      kind: 'model.reply',
      thread: 'conversation',
      content: { kind: 'present', payload: { fields: { text: 'Yes, since noon.' }, payload: {} } },
    },
    {
      eventID: '0b4f2c1e-8a6d-4e3b-9f21-1c7d5e9a0b03',
      atMs: 1_700_000_150_000,
      actor: 'system',
      kind: 'task_message',
      thread: 'conversation',
      content: {
        kind: 'present',
        payload: { fields: { body: 'The tide table is ready.' }, payload: { kind: 'note' } },
      },
    },
    {
      eventID: '0b4f2c1e-8a6d-4e3b-9f21-1c7d5e9a0b04',
      atMs: 1_700_000_200_000,
      actor: 'owner',
      kind: 'owner_message',
      thread: 'conversation',
      content: { kind: 'erased', erasedAtMs: 1_700_000_300_000 },
    },
  ]);

  const host = await ctx.startHost();
  const read = await host.owner.act('conversation.read', {});

  const shortIDs = await Promise.all(
    ['01', '02', '03', '04'].map((end) =>
      host.readShortID(`0b4f2c1e-8a6d-4e3b-9f21-1c7d5e9a0b${end}`),
    ),
  );

  expect(shortIDs).toSatisfyAll(
    (shortID) => typeof shortID === 'string' && /^msg_[0-9a-z]{4}$/u.test(shortID),
  );

  expect(read).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    sources: expect.any(Array),
    value: [
      {
        messageID: '0b4f2c1e-8a6d-4e3b-9f21-1c7d5e9a0b01',
        atMs: 1_700_000_000_000,
        author: { kind: 'actor', actorID: 'owner-1' },
        state: 'present',
        text: 'Is the shed locked?',
      },
      {
        messageID: '0b4f2c1e-8a6d-4e3b-9f21-1c7d5e9a0b02',
        atMs: 1_700_000_100_000,
        author: { kind: 'sender', sender: 'assistant' },
        state: 'present',
        text: 'Yes, since noon.',
      },
      {
        messageID: '0b4f2c1e-8a6d-4e3b-9f21-1c7d5e9a0b03',
        atMs: 1_700_000_150_000,
        author: { kind: 'sender', sender: 'tasks' },
        state: 'present',
        text: 'The tide table is ready.',
      },
      {
        messageID: '0b4f2c1e-8a6d-4e3b-9f21-1c7d5e9a0b04',
        atMs: 1_700_000_200_000,
        author: { kind: 'actor', actorID: 'owner-1' },
        state: 'forgotten',
      },
    ],
  });
});

test('it refuses a readable v1 message with no text as damage, and writes no message', async () => {
  const ctx = await setupTest();

  const imported = await ctx.importV1([
    {
      eventID: '2d6b4e3a-0c8f-4a5d-9b43-3e9f7a1c2d11',
      atMs: 1_700_000_000_000,
      actor: 'assistant',
      kind: 'model.reply',
      thread: 'conversation',
      content: { kind: 'present', payload: { fields: {}, payload: {} } },
    },
  ]);

  const host = await ctx.startHost();
  const read = await host.owner.act('conversation.read', {});

  expect({ imported, read }).toStrictEqual({
    imported: {
      report: {
        counts: {},
        excluded: [],
        accounted: {},
        refusals: [
          {
            code: 'source-damaged',
            detail:
              'v1 record 1 (model.reply) has no text to import as a message. Restore the v1 data from a backup taken by v1, and import again.',
          },
        ],
      },
      mismatches: [
        {
          what: 'conversation history',
          detail:
            'v1 record 1 (model.reply) has no text to import as a message. Restore the v1 data from a backup taken by v1, and import again.',
        },
      ],
    },
    read: expect.objectContaining({ kind: 'done', value: [] }),
  });
});

test('it counts a turn whose key v1 lost or discarded apart from a turn the owner forgot', async () => {
  const ctx = await setupTest();

  const imported = await ctx.importV1([
    {
      eventID: '2d6b4e3a-0c8f-4a5d-9b43-3e9f7a1c2d01',
      atMs: 1_700_000_000_000,
      actor: 'owner',
      kind: 'owner_message',
      thread: 'conversation',
      content: { kind: 'erased', erasedAtMs: 1_700_000_050_000 },
    },
    {
      eventID: '2d6b4e3a-0c8f-4a5d-9b43-3e9f7a1c2d02',
      atMs: 1_700_000_100_000,
      actor: 'owner',
      kind: 'owner_message',
      thread: 'conversation',
      content: { kind: 'gone', keyGone: 'lost' },
    },
    {
      eventID: '2d6b4e3a-0c8f-4a5d-9b43-3e9f7a1c2d03',
      atMs: 1_700_000_200_000,
      actor: 'assistant',
      kind: 'model.reply',
      thread: 'conversation',
      content: { kind: 'gone', keyGone: 'discarded' },
    },
  ]);

  expect(imported).toStrictEqual({
    report: {
      counts: {
        'conversation.messages': 3,
        'conversation.forgotten': 1,
        'conversation.discarded': 1,
        'conversation.lost': 1,
        'conversation.contextRecords': 0,
        'conversation.files': 0,
        'conversation.unseenAttachments': 0,
      },
      excluded: [],
      accounted: {},
      unseen: [],
    },
    mismatches: [],
  });
});

test('it counts what it imported and verifies every message against its history', async () => {
  const ctx = await setupTest();

  const imported = await ctx.importV1([
    {
      eventID: '1c5a3d2f-9b7e-4f4c-8a32-2d8e6f0b1c01',
      atMs: 1_700_000_000_000,
      actor: 'assistant',
      kind: 'model.transcript_opened',
      thread: 'conversation',
      content: { kind: 'present', payload: { fields: { messages: [] }, payload: {} } },
    },
    {
      eventID: '1c5a3d2f-9b7e-4f4c-8a32-2d8e6f0b1c02',
      atMs: 1_700_000_100_000,
      actor: 'owner',
      kind: 'owner_message',
      thread: 'conversation',
      content: { kind: 'present', payload: { fields: { text: 'Water the ferns.' }, payload: {} } },
    },
  ]);

  expect(imported).toStrictEqual({
    report: {
      counts: {
        'conversation.messages': 1,
        'conversation.forgotten': 0,
        'conversation.discarded': 0,
        'conversation.lost': 0,
        'conversation.contextRecords': 1,
        'conversation.files': 0,
        'conversation.unseenAttachments': 0,
      },
      excluded: [],
      accounted: {},
      unseen: [],
    },
    mismatches: [],
  });
});

test("it verifies the conversation's session records with a kept-open task's thread beside it", async () => {
  const ctx = await setupTest();

  const imported = await ctx.importV1(
    [
      {
        eventID: '7d2e4b6a-1c3f-4a5b-8d9e-0f1a2b3c4d01',
        atMs: 1_700_000_000_000,
        actor: 'assistant',
        kind: 'model.transcript_opened',
        thread: 'conversation',
        content: { kind: 'present', payload: { fields: { messages: [] }, payload: {} } },
      },
      {
        eventID: '7d2e4b6a-1c3f-4a5b-8d9e-0f1a2b3c4d02',
        atMs: 1_700_000_100_000,
        actor: 'owner',
        kind: 'owner_message',
        thread: 'conversation',
        content: { kind: 'present', payload: { fields: { text: 'Oil the gate.' }, payload: {} } },
      },
    ],
    'c55pondpnd',
  );

  expect(imported.mismatches).toStrictEqual([]);
});

test('it finds a stored conversation thread that names none of its session records', async () => {
  const ctx = await setupTest();

  // The ID of the conversation's own thread, so the thread is opened again with no reference.
  const imported = await ctx.importV1(
    [
      {
        eventID: '8e3f5c7b-2d4a-4b6c-9e0f-1a2b3c4d5e01',
        atMs: 1_700_000_000_000,
        actor: 'assistant',
        kind: 'model.transcript_opened',
        thread: 'conversation',
        content: { kind: 'present', payload: { fields: { messages: [] }, payload: {} } },
      },
      {
        eventID: '8e3f5c7b-2d4a-4b6c-9e0f-1a2b3c4d5e02',
        atMs: 1_700_000_100_000,
        actor: 'owner',
        kind: 'owner_message',
        thread: 'conversation',
        content: { kind: 'present', payload: { fields: { text: 'Prune the vine.' }, payload: {} } },
      },
    ],
    'conversation',
  );

  expect(imported.mismatches).toStrictEqual([
    {
      what: expect.any(String),
      detail: expect.stringContaining('links 0 session records where v1 held 1'),
    },
  ]);
});

test("it forgets an imported turn with its history record, and keeps the thread's transcripts, summaries and other turns", async () => {
  const ctx = await setupTest();

  await ctx.importV1([
    {
      eventID: '2d6b4e3a-0c8f-4a5d-9b43-3e9f7a1c2d01',
      atMs: 1_700_000_000_000,
      actor: 'assistant',
      kind: 'model.transcript_opened',
      thread: 'conversation',
      content: { kind: 'present', payload: { fields: { system: 'Be brief.' }, payload: {} } },
    },
    {
      eventID: '2d6b4e3a-0c8f-4a5d-9b43-3e9f7a1c2d02',
      atMs: 1_700_000_100_000,
      actor: 'owner',
      kind: 'owner_message',
      thread: 'conversation',
      content: {
        kind: 'present',
        payload: { fields: { text: 'The locker code is 2291.' }, payload: {} },
      },
    },
    {
      eventID: '2d6b4e3a-0c8f-4a5d-9b43-3e9f7a1c2d03',
      atMs: 1_700_000_200_000,
      actor: 'assistant',
      kind: 'model.reply',
      thread: 'conversation',
      content: { kind: 'present', payload: { fields: { text: 'Noted.' }, payload: {} } },
    },
    {
      eventID: '2d6b4e3a-0c8f-4a5d-9b43-3e9f7a1c2d04',
      atMs: 1_700_000_300_000,
      actor: 'assistant',
      kind: 'model.session_summarized',
      thread: 'conversation',
      content: {
        kind: 'present',
        payload: { fields: { summary: 'The locker code is 2291.' }, payload: {} },
      },
    },
    {
      eventID: '2d6b4e3a-0c8f-4a5d-9b43-3e9f7a1c2d05',
      atMs: 1_700_000_400_000,
      actor: 'assistant',
      kind: 'model.message',
      thread: 'task-tides',
      content: { kind: 'present', payload: { fields: { text: 'Tides at 06:10.' }, payload: {} } },
    },
  ]);

  const host = await ctx.startHost();

  const forgotten = await host.owner.act('conversation.forget', {
    messageID: '2d6b4e3a-0c8f-4a5d-9b43-3e9f7a1c2d02',
  });

  const states = await host.readPayloadStates();

  expect({
    forgotten,
    states: [
      '2d6b4e3a-0c8f-4a5d-9b43-3e9f7a1c2d01',
      '2d6b4e3a-0c8f-4a5d-9b43-3e9f7a1c2d02',
      '2d6b4e3a-0c8f-4a5d-9b43-3e9f7a1c2d03',
      '2d6b4e3a-0c8f-4a5d-9b43-3e9f7a1c2d04',
      '2d6b4e3a-0c8f-4a5d-9b43-3e9f7a1c2d05',
    ].map((eventID) => states.get(eventID)),
  }).toStrictEqual({
    forgotten: {
      kind: 'done',
      actionID: expect.any(String),
      sources: [],
      value: { kind: 'forgotten', sources: [] },
      changed: expect.any(String),
    },
    states: ['present', 'erased', 'present', 'present', 'present'],
  });
});

test('it forgets the records of the report an imported turn delivered', async () => {
  const ctx = await setupTest();

  await ctx.importV1([
    {
      eventID: '3e7c5f4b-1d9a-4b6e-8c54-4fa08b2d3e01',
      atMs: 1_700_000_000_000,
      actor: 'system',
      kind: 'task.run_report_requested',
      thread: 'task-tides',
      content: {
        kind: 'present',
        payload: { fields: { summary: 'High tide 06:10.' }, payload: { reportID: 'r7k2' } },
      },
    },
    {
      eventID: '3e7c5f4b-1d9a-4b6e-8c54-4fa08b2d3e02',
      atMs: 1_700_000_100_000,
      actor: 'system',
      kind: 'task.run_ended',
      thread: 'task-tides',
      content: {
        kind: 'present',
        payload: { fields: { body: 'High tide 06:10.' }, payload: { reportID: 'r7k2' } },
      },
    },
    {
      eventID: '3e7c5f4b-1d9a-4b6e-8c54-4fa08b2d3e03',
      atMs: 1_700_000_200_000,
      actor: 'system',
      kind: 'task_message',
      thread: 'conversation',
      content: {
        kind: 'present',
        payload: {
          fields: { body: 'High tide 06:10.' },
          payload: { kind: 'report', messageID: 'r7k2' },
        },
      },
    },
  ]);

  const host = await ctx.startHost();

  await host.owner.act('conversation.forget', {
    messageID: '3e7c5f4b-1d9a-4b6e-8c54-4fa08b2d3e03',
  });

  const states = await host.readPayloadStates();

  expect(
    [
      '3e7c5f4b-1d9a-4b6e-8c54-4fa08b2d3e01',
      '3e7c5f4b-1d9a-4b6e-8c54-4fa08b2d3e02',
      '3e7c5f4b-1d9a-4b6e-8c54-4fa08b2d3e03',
    ].map((eventID) => states.get(eventID)),
  ).toStrictEqual(['erased', 'erased', 'erased']);
});

test("it forgets another feature's imported copy that names the turn, and keeps that feature's other events", async () => {
  const ctx = await setupTest();

  await ctx.importV1([
    {
      eventID: '4f8d6a5c-2e0b-4c7f-9d65-5ab19c3e4f01',
      atMs: 1_700_000_000_000,
      actor: 'owner',
      kind: 'owner_message',
      thread: 'conversation',
      content: {
        kind: 'present',
        payload: { fields: { text: 'My sister lives in Leeds.' }, payload: {} },
      },
    },
    {
      eventID: '4f8d6a5c-2e0b-4c7f-9d65-5ab19c3e4f02',
      atMs: 1_700_000_100_000,
      actor: 'system',
      kind: 'memory.quoted',
      thread: 'memory-item',
      references: [
        {
          role: 'copies',
          target: { type: 'threads.message', id: '4f8d6a5c-2e0b-4c7f-9d65-5ab19c3e4f01' },
        },
      ],
      content: { kind: 'present', payload: { quote: 'sister lives in Leeds' } },
    },
    {
      eventID: '4f8d6a5c-2e0b-4c7f-9d65-5ab19c3e4f03',
      atMs: 1_700_000_200_000,
      actor: 'system',
      kind: 'memory.quoted',
      thread: 'memory-item',
      content: { kind: 'present', payload: { quote: 'likes ferns' } },
    },
  ]);

  const host = await ctx.startHost();

  await host.owner.act('conversation.forget', {
    messageID: '4f8d6a5c-2e0b-4c7f-9d65-5ab19c3e4f01',
  });

  const states = await host.readPayloadStates();

  expect(
    ['4f8d6a5c-2e0b-4c7f-9d65-5ab19c3e4f02', '4f8d6a5c-2e0b-4c7f-9d65-5ab19c3e4f03'].map(
      (eventID) => states.get(eventID),
    ),
  ).toStrictEqual(['erased', 'present']);
});

test('it reads a forgotten imported turn the same after a projection rebuild', async () => {
  const ctx = await setupTest();

  await ctx.importV1([
    {
      eventID: '5a9e7b6d-3f1c-4d8a-8e76-6bc2ad4f5a01',
      atMs: 1_700_000_000_000,
      actor: 'owner',
      kind: 'owner_message',
      thread: 'conversation',
      content: { kind: 'present', payload: { fields: { text: 'Gate code 4417.' }, payload: {} } },
    },
    {
      eventID: '5a9e7b6d-3f1c-4d8a-8e76-6bc2ad4f5a02',
      atMs: 1_700_000_100_000,
      actor: 'assistant',
      kind: 'model.reply',
      thread: 'conversation',
      content: { kind: 'present', payload: { fields: { text: 'Saved.' }, payload: {} } },
    },
  ]);

  const first = await ctx.startHost();

  await first.owner.act('conversation.forget', {
    messageID: '5a9e7b6d-3f1c-4d8a-8e76-6bc2ad4f5a01',
  });

  const live = await first.owner.act('conversation.read', {});

  await first.stop();
  await ctx.staleProjections();

  const second = await ctx.startHost();
  const rebuilt = await second.owner.act('conversation.read', {});

  expect({ ...rebuilt, actionID: 'any' }).toStrictEqual({ ...live, actionID: 'any' });
});

test("it keeps v1's records of the thread and another feature's copy of it when the owner forgets a turn", async () => {
  const ctx = await setupTest();

  await ctx.importV1([
    {
      eventID: '6b0f8c7e-4a2d-4e9b-9f87-7cd3be5a6b01',
      atMs: 1_700_000_000_000,
      actor: 'assistant',
      kind: 'model.session_summarized',
      thread: 'conversation',
      content: {
        kind: 'present',
        payload: { fields: { summary: 'The cat eats at six.' }, payload: {} },
      },
    },
    {
      eventID: '6b0f8c7e-4a2d-4e9b-9f87-7cd3be5a6b02',
      atMs: 1_700_000_050_000,
      actor: 'owner',
      kind: 'owner_message',
      thread: 'conversation',
      content: {
        kind: 'present',
        payload: { fields: { text: 'Feed the cat at six.' }, payload: {} },
      },
    },
    {
      eventID: '6b0f8c7e-4a2d-4e9b-9f87-7cd3be5a6b03',
      atMs: 1_700_000_100_000,
      actor: 'system',
      kind: 'memory.compacted',
      thread: 'loop',
      references: [{ role: 'copies', target: { type: 'threads.thread', id: 'conversation' } }],
      content: { kind: 'present', payload: { summary: 'The cat eats at six.' } },
    },
  ]);

  const host = await ctx.startHost();

  await host.owner.act('conversation.forget', {
    messageID: '6b0f8c7e-4a2d-4e9b-9f87-7cd3be5a6b02',
  });

  const states = await host.readPayloadStates();

  expect({
    summary: states.get('6b0f8c7e-4a2d-4e9b-9f87-7cd3be5a6b01'),
    copy: states.get('6b0f8c7e-4a2d-4e9b-9f87-7cd3be5a6b03'),
    sessionCopies: await host.readSessionCopies(),
  }).toStrictEqual({
    summary: 'present',
    copy: 'present',
    sessionCopies: ['6b0f8c7e-4a2d-4e9b-9f87-7cd3be5a6b01'],
  });
});

test('it shows no reply that v1 voided, and keeps that reply with the thread when the owner forgets a turn', async () => {
  const ctx = await setupTest();

  await ctx.importV1([
    {
      eventID: '7c1a9d8f-5b3e-4fa0-8a98-8de4cf6b7c01',
      atMs: 1_700_000_000_000,
      actor: 'owner',
      kind: 'owner_message',
      thread: 'conversation',
      content: { kind: 'present', payload: { fields: { text: 'When is bin day?' }, payload: {} } },
    },
    {
      eventID: '7c1a9d8f-5b3e-4fa0-8a98-8de4cf6b7c02',
      atMs: 1_700_000_100_000,
      actor: 'assistant',
      kind: 'model.reply',
      thread: 'conversation',
      content: { kind: 'present', payload: { fields: { text: 'Monday, I think.' }, payload: {} } },
    },
    {
      eventID: '7c1a9d8f-5b3e-4fa0-8a98-8de4cf6b7c03',
      atMs: 1_700_000_200_000,
      actor: 'system',
      kind: 'model.reply_voided',
      thread: 'conversation',
      content: {
        kind: 'present',
        payload: { payload: { replySequence: 2, runID: 'run-3', reason: 'attempt_failed' } },
      },
    },
  ]);

  const host = await ctx.startHost();
  const read = await host.owner.act('conversation.read', {});

  await host.owner.act('conversation.forget', {
    messageID: '7c1a9d8f-5b3e-4fa0-8a98-8de4cf6b7c01',
  });

  invariant(read.kind === 'done', 'the owner reads the conversation');

  const states = await host.readPayloadStates();

  expect({
    readIDs: read.value.map((message) => message.messageID),
    voided: states.get('7c1a9d8f-5b3e-4fa0-8a98-8de4cf6b7c02'),
    sessionCopies: await host.readSessionCopies(),
  }).toStrictEqual({
    readIDs: ['7c1a9d8f-5b3e-4fa0-8a98-8de4cf6b7c01'],
    voided: 'present',
    sessionCopies: ['7c1a9d8f-5b3e-4fa0-8a98-8de4cf6b7c02'],
  });
});

test('it imports the v1 conversation through the history writer onto the kernel, counting the forgotten turn', async () => {
  const ctx = await setupTest();
  const imported = await ctx.importV1Source();

  expect(imported.outcome).toMatchObject({
    kind: 'imported',
    manifest: {
      counts: {
        'conversation.messages': 4,
        'conversation.forgotten': 1,
        'conversation.discarded': 0,
        'conversation.lost': 0,
      },
      accounts: [],
    },
  });
});

test('it lets the owner read every imported turn after the first start, the forgotten one with no text, each by its imported author', async () => {
  const ctx = await setupTest();
  const after = await ctx.importV1Source();

  expect(after.read).toMatchObject({
    kind: 'done',
    value: [
      {
        messageID: '6f1d3a52-6a4e-4a8b-9a63-0d6c1e7f2b10',
        author: { kind: 'actor', actorID: after.ownerID },
        state: 'present',
        text: 'SYNTH-alpha',
      },
      {
        messageID: '0b5e8c27-3d41-4f7a-8e2c-91a4d6b3f058',
        author: { kind: 'actor', actorID: after.ownerID },
        state: 'forgotten',
      },
      {
        messageID: '5a7c1e93-2b4d-4f68-9e0a-3c8d1b6f2e47',
        author: { kind: 'sender', sender: 'assistant' },
        state: 'present',
        text: 'SYNTH-reply',
      },
      {
        messageID: '9e2b4c71-6d3a-4b85-a1f0-7c5e2d9b8a36',
        author: { kind: 'sender', sender: 'tasks' },
        state: 'present',
        text: 'SYNTH-task-note',
      },
    ],
  });
});

test('it counts the pictures of a v1 message with no words as files, and lists as unseen only an attachment v1 recorded no type for', async () => {
  const ctx = await setupTest();

  const imported = await ctx.importV1Source([
    {
      record: buildV1Record({
        sequence: 8,
        kind: 'owner_message',
        contentSource: 'owner',
        payload: '{"images":[{"mediaType":"image/png"},{"mediaType":"image/jpeg"}]}',
      }),
      keyID: '3c9a7e15-8b2d-4f06-a4e1-6d0b9c3f5a28',
      content: '{"text":""}',
      attachments: [
        new TextEncoder().encode('SYNTH-photo-bytes'),
        new TextEncoder().encode('SYNTH-second-photo-bytes'),
      ],
    },
  ]);

  expect({ outcome: imported.outcome, read: imported.read }).toMatchObject({
    outcome: {
      kind: 'imported',
      manifest: {
        counts: {
          'conversation.messages': 5,
          'conversation.files': 2,
          'conversation.unseenAttachments': 1,
        },
        unseen: [
          {
            importer: 'conversation',
            what: 'v1 message 2',
            detail:
              'v1 recorded no known type for 1 attachment and never showed it, so it stays only in imported history, where no read shows it',
          },
        ],
      },
    },
    read: {
      kind: 'done',
      value: expect.arrayContaining([
        {
          messageID: '3c9a7e15-8b2d-4f06-a4e1-6d0b9c3f5a28',
          atMs: expect.any(Number),
          author: { kind: 'actor', actorID: imported.ownerID },
          state: 'present',
          text: '',
          files: [expect.any(String), expect.any(String)],
        },
      ]),
    },
  });
});

test('it shows a v1 picture in the message that brought it', async () => {
  const ctx = await setupTest();
  const kalePicture = await encodeTestPicture({ width: 4, height: 3 }, 'png');
  const peasPicture = await encodeTestPicture({ width: 5, height: 2 }, 'jpeg');

  const kale = new Uint8Array(kalePicture);
  const peas = new Uint8Array(peasPicture);

  const imported = await ctx.importV1([
    {
      eventID: '9e3c1fab-7d5a-4bc2-8cba-af06eb8d9e01',
      atMs: 1_700_000_000_000,
      actor: 'owner',
      kind: 'owner_message',
      thread: 'conversation',
      content: {
        kind: 'present',
        payload: {
          fields: { text: 'Kale and peas are up.' },
          payload: { images: [{ mediaType: 'image/png' }, { mediaType: 'image/jpeg' }] },
        },
        attachments: [kale, peas],
      },
    },
  ]);

  const host = await ctx.startHost();
  const read = await host.owner.act('conversation.read', {});
  const fileIDs = await host.readMessageFiles('9e3c1fab-7d5a-4bc2-8cba-af06eb8d9e01');
  const shown = await Promise.all(fileIDs.map((fileID) => host.readFile(fileID)));

  // The list leaves out uploads, so it names each file.
  const listed = await Promise.all(
    fileIDs.map((id) =>
      host.owner.act('files.list', { file: field.id('files.file').parse(id), limit: 1 }),
    ),
  );

  expect({
    mismatches: imported.mismatches,
    value: read.kind === 'done' ? read.value : null,
    files: shown,
    listed: listed.flatMap((page) => (page.kind === 'done' ? page.value.files : [])),
  }).toStrictEqual({
    mismatches: [],
    value: [
      {
        messageID: '9e3c1fab-7d5a-4bc2-8cba-af06eb8d9e01',
        atMs: 1_700_000_000_000,
        author: { kind: 'actor', actorID: 'owner-1' },
        state: 'present',
        text: 'Kale and peas are up.',
        files: fileIDs,
      },
    ],
    files: [
      {
        kind: 'read',
        file: {
          id: expect.any(String),
          name: 'image.png',
          mediaType: 'image/png',
          bytes: kale.byteLength,
          durationMs: null,
        },
        bytes: kale,
      },
      {
        kind: 'read',
        file: {
          id: expect.any(String),
          name: 'image.jpg',
          mediaType: 'image/jpeg',
          bytes: peas.byteLength,
          durationMs: null,
        },
        bytes: peas,
      },
    ],
    listed: [
      expect.objectContaining({
        file: fileIDs[0],
        feature: 'files',
        threadID: 'conversation',
        savedAtMs: 1_700_000_000_000,
        madeWith: { type: 'threads.message', id: '9e3c1fab-7d5a-4bc2-8cba-af06eb8d9e01' },
      }),
      expect.objectContaining({ file: fileIDs[1] }),
    ],
  });
});

test('it keeps a v1 recording with its message under the name v1 had for it, behind a picture', async () => {
  const ctx = await setupTest();
  const picture = await encodeTestPicture({ width: 4, height: 3 }, 'png');

  const recording = buildWAVBytes(1);

  await ctx.importV1([
    {
      eventID: '0f4d2abc-8e6b-4cd3-9dcb-b017fc9eaf01',
      atMs: 1_700_000_000_000,
      actor: 'owner',
      kind: 'owner_message',
      thread: 'conversation',
      content: {
        kind: 'present',
        payload: {
          fields: { text: 'Which bird is this?', audioNames: ['dawn.wav'] },
          payload: {
            images: [{ mediaType: 'image/png' }],
            audio: [{ mediaType: 'audio/wav', bytes: recording.byteLength, durationSeconds: 1 }],
          },
        },
        attachments: [picture, recording],
      },
    },
  ]);

  const host = await ctx.startHost();
  const [, fileID] = await host.readMessageFiles('0f4d2abc-8e6b-4cd3-9dcb-b017fc9eaf01');

  invariant(fileID !== undefined, 'the message shows the recording');

  const file = await host.readFile(fileID);

  expect(file).toMatchObject({
    kind: 'read',
    file: { name: 'dawn.wav', mediaType: 'audio/wav', durationMs: 1000 },
    bytes: recording,
  });
});

test('it marks the parts of a v1 message that were pasted or dropped', async () => {
  const ctx = await setupTest();

  await ctx.importV1([
    {
      eventID: '1a5e3bcd-9f7c-4de4-8edc-c128adafb001',
      atMs: 1_700_000_000_000,
      actor: 'owner',
      kind: 'owner_message',
      thread: 'conversation',
      content: {
        kind: 'present',
        payload: {
          fields: {
            text: 'Read this: sow in May',
            spans: [
              { start: 0, end: 11, source: 'typed' },
              { start: 11, end: 21, source: 'pasted' },
            ],
          },
          payload: {},
        },
      },
    },
  ]);

  const host = await ctx.startHost();
  const value = await host.readMessageValue('1a5e3bcd-9f7c-4de4-8edc-c128adafb001');

  expect(value).toStrictEqual({
    text: 'Read this: sow in May',
    pasted: [{ start: 11, end: 21, source: 'pasted' }],
  });
});

test('it takes the files and the history record of an imported message when the owner forgets it, and keeps those of the others', async () => {
  const ctx = await setupTest();
  const gate = await encodeTestPicture({ width: 4, height: 3 }, 'png');
  const fern = await encodeTestPicture({ width: 5, height: 2 }, 'png');

  await ctx.importV1([
    {
      eventID: '2b6f4cde-a08d-4ef5-9fed-d239beb0c101',
      atMs: 1_700_000_000_000,
      actor: 'owner',
      kind: 'owner_message',
      thread: 'conversation',
      content: {
        kind: 'present',
        payload: {
          fields: { text: 'The gate code.' },
          payload: { images: [{ mediaType: 'image/png' }] },
        },
        attachments: [gate],
      },
    },
    {
      eventID: '2b6f4cde-a08d-4ef5-9fed-d239beb0c102',
      atMs: 1_700_000_100_000,
      actor: 'owner',
      kind: 'owner_message',
      thread: 'conversation',
      content: {
        kind: 'present',
        payload: {
          fields: { text: 'The fern.' },
          payload: { images: [{ mediaType: 'image/png' }] },
        },
        attachments: [fern],
      },
    },
  ]);

  const host = await ctx.startHost();
  const [gateID = ''] = await host.readMessageFiles('2b6f4cde-a08d-4ef5-9fed-d239beb0c101');
  const [fernID = ''] = await host.readMessageFiles('2b6f4cde-a08d-4ef5-9fed-d239beb0c102');

  await host.owner.act('conversation.forget', {
    messageID: '2b6f4cde-a08d-4ef5-9fed-d239beb0c101',
  });

  await waitForQuiet();

  const states = await host.readPayloadStates();

  expect({
    gate: await host.readFile(gateID),
    stored: await host.readStoredFiles(),
    history: [
      states.get('2b6f4cde-a08d-4ef5-9fed-d239beb0c101'),
      states.get('2b6f4cde-a08d-4ef5-9fed-d239beb0c102'),
    ],
  }).toStrictEqual({
    gate: { kind: 'missing' },
    stored: { files: [{ fileID: fernID, state: 'saved' }], contents: 1 },
    history: ['erased', 'present'],
  });
});

test('it erases the history record of an imported picture that the owner forgets by itself, and keeps the words of its message', async () => {
  const ctx = await setupTest();
  const picture = await encodeTestPicture({ width: 4, height: 3 }, 'png');

  await ctx.importV1([
    {
      eventID: '3c705def-b19e-4f06-a0fe-e34acfc1d201',
      atMs: 1_700_000_000_000,
      actor: 'owner',
      kind: 'owner_message',
      thread: 'conversation',
      content: {
        kind: 'present',
        payload: {
          fields: { text: 'My new passport.' },
          payload: { images: [{ mediaType: 'image/png' }] },
        },
        attachments: [picture],
      },
    },
  ]);

  const host = await ctx.startHost();
  const [fileID = ''] = await host.readMessageFiles('3c705def-b19e-4f06-a0fe-e34acfc1d201');

  await host.owner.actByName('kernel.forget', { subject: { type: 'files.file', id: fileID } });

  const states = await host.readPayloadStates();
  const read = await host.owner.act('conversation.read', {});

  expect({
    file: await host.readFile(fileID),
    history: states.get('3c705def-b19e-4f06-a0fe-e34acfc1d201'),
    read,
  }).toMatchObject({
    file: { kind: 'missing' },
    history: 'erased',
    read: { kind: 'done', value: [{ state: 'present', text: 'My new passport.' }] },
  });
});

test('it answers no imported message on the first start, and reads each one as history once you write', async () => {
  const ctx = await setupTest();

  await ctx.importV1([
    {
      eventID: '8d2b0e9a-6c4f-4ab1-9ba9-9ef5da7c8d01',
      atMs: 1_700_000_000_000,
      actor: 'owner',
      kind: 'owner_message',
      thread: 'conversation',
      content: { kind: 'present', payload: { fields: { text: 'Sow the peas.' }, payload: {} } },
    },
    {
      eventID: '8d2b0e9a-6c4f-4ab1-9ba9-9ef5da7c8d02',
      atMs: 1_700_000_100_000,
      actor: 'system',
      kind: 'task_message',
      thread: 'conversation',
      content: {
        kind: 'present',
        payload: { fields: { body: 'The peas are in.' }, payload: { kind: 'note' } },
      },
    },
  ]);

  const host = await ctx.startHost();

  await waitForQuiet();

  const atStart = ctx.requests.length;

  await host.owner.act('conversation.post', { text: 'And the beans?' });

  await waitForQuiet();

  const read = await host.owner.act('conversation.read', {});

  invariant(read.kind === 'done', 'the owner reads the conversation');

  expect({
    atStart,
    requests: ctx.requests.length,
    texts: read.value.map((message) => (message.state === 'present' ? message.text : null)),
  }).toStrictEqual({
    atStart: 0,
    requests: 1,
    texts: ['Sow the peas.', 'The peas are in.', 'And the beans?', 'Good morning.'],
  });
});
