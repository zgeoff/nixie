import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { conversation } from '@heynixie/conversation';
import { start } from '@heynixie/core';
import type { Actor } from '@heynixie/core';
import { stageImport } from '@heynixie/core/import';
import { manualClock } from '@heynixie/core/test-utils';
import type { JsonObject, Reference } from '@heynixie/events';
import { openLocalKeyRing } from '@heynixie/events';
import { importEvents } from '@heynixie/events/import';
import { seedStaleProjections } from '@heynixie/events/test-utils';
import { openSqliteStore } from '@heynixie/store-sqlite';
import type { StagedStore, V1Source } from '@heynixie/v1-import/extension';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { v1Conversation } from './v1-conversation.ts';

interface HistoryRecord {
  readonly eventID: string;
  readonly atMs: number;
  readonly actor: 'owner' | 'assistant' | 'system';
  readonly kind: string;
  readonly thread: string;

  // The v1 sequence; the record's place in the list, from 1, when left out.
  readonly sequence?: number;
  readonly references?: readonly Reference[];
  readonly content:
    | { readonly kind: 'present'; readonly payload: JsonObject }
    | { readonly kind: 'erased'; readonly erasedAtMs: number };
}

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'v1-conversation-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const dataPath = join(folder, 'nixie.db');
  const rootKey = crypto.getRandomValues(new Uint8Array(32));

  const actors = {
    ownerID: crypto.randomUUID(),
    assistantID: crypto.randomUUID(),
    systemID: 'system/history',
  };

  const owner: Actor = { actorID: actors.ownerID, role: 'owner' };

  const openStore = () => {
    const opened = openSqliteStore(dataPath);

    invariant(opened.kind === 'opened', 'the store opens');

    return opened.store;
  };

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
  };

  const actorIDs = {
    owner: actors.ownerID,
    assistant: actors.assistantID,
    system: actors.systemID,
  };

  return {
    // Stages a fresh store, writes each record as the general importer writes v1 history, then
    // runs the conversation importer's run and verify and activates the store.
    importV1: async (records: readonly HistoryRecord[]) => {
      const store = openStore();

      onTestFinished(() => {
        store.close();
      });

      const staged = stageImport({
        store,
        keyRing: openLocalKeyRing(rootKey),
        features: [conversation()],
        clock: systemClock,
      });

      invariant(staged.kind === 'staged', 'the target stages');

      staged.transaction((sql, log) => {
        staged.actor(sql, owner);
        staged.actor(sql, { actorID: actors.assistantID, role: 'assistant' });

        const imported = importEvents(
          sql,
          log,
          records.map((record, index) => ({
            eventID: record.eventID,
            open: { v1: { sequence: record.sequence ?? index + 1, kind: record.kind } },
            atMs: record.atMs,
            actorID: actorIDs[record.actor],
            kind: record.kind.startsWith('memory.') ? record.kind : `history.${record.kind}`,
            subject: { type: 'thread', id: record.thread },
            references: record.references ?? [],
            content: record.content,
          })),
        );

        invariant(imported.kind === 'imported', 'the history imports');
      });

      const target: StagedStore = {
        transaction: (work) => staged.transaction(work),
        eventIDOf: () => {
          throw new Error('the conversation importer names no v1 sequence');
        },
        actors,
      };

      const importer = v1Conversation();

      const report = await importer.run(source, target);
      const mismatches = await importer.verify(source, target);

      staged.activate({ sourceFingerprint: 'synthetic', counts: report.counts });
      store.close();

      return { report, mismatches };
    },
    staleProjections: () => {
      const store = openStore();

      seedStaleProjections(store);

      store.close();
    },
    startHost: async () => {
      const started = await start(async (scope) => ({
        store: await scope.open('store', openStore),
        keyRing: openLocalKeyRing(rootKey),
        features: [conversation()],
        policy: {
          'conversation.post': () => ({ kind: 'allow' }) as const,
          'conversation.read': () => ({ kind: 'allow' }) as const,
          'conversation.forget': () => ({ kind: 'allow' }) as const,
        },
        clock: manualClock(1_800_000_000_000),
      }));

      invariant(started.kind === 'running', 'the imported store starts');
      onTestFinished(() => started.stop());

      return {
        stop: () => started.stop(),
        client: started.client(owner, [
          'conversation.post',
          'conversation.read',
          'conversation.forget',
        ]),
        readPayloadStates: () =>
          new Map(
            started
              .history({ limit: 500 })
              .map((event) => [event.eventID, event.payload.kind] as const),
          ),
      };
    },
    actors,
  };
}

test('it imports the turns of the v1 conversation in order, with their authors and the turns v1 forgot', async () => {
  const ctx = setupTest();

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
      atMs: 1_700_000_200_000,
      actor: 'owner',
      kind: 'owner_message',
      thread: 'conversation',
      content: { kind: 'erased', erasedAtMs: 1_700_000_300_000 },
    },
  ]);

  const host = await ctx.startHost();
  const read = await host.client.call('conversation.read', {});

  expect(read).toStrictEqual({
    kind: 'done',
    value: [
      {
        messageID: '0b4f2c1e-8a6d-4e3b-9f21-1c7d5e9a0b01',
        atMs: 1_700_000_000_000,
        author: { kind: 'actor', actorID: ctx.actors.ownerID },
        state: 'present',
        text: 'Is the shed locked?',
      },
      {
        messageID: '0b4f2c1e-8a6d-4e3b-9f21-1c7d5e9a0b02',
        atMs: 1_700_000_100_000,
        author: { kind: 'actor', actorID: ctx.actors.assistantID },
        state: 'present',
        text: 'Yes, since noon.',
      },
      {
        messageID: '0b4f2c1e-8a6d-4e3b-9f21-1c7d5e9a0b03',
        atMs: 1_700_000_200_000,
        author: { kind: 'actor', actorID: ctx.actors.ownerID },
        state: 'forgotten',
      },
    ],
  });
});

test('it counts what it imported and verifies every message against its history', async () => {
  const ctx = setupTest();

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
        'conversation.contextRecords': 1,
      },
      excluded: [],
    },
    mismatches: [],
  });
});

test("it forgets an imported turn with its history record and its thread's transcripts and summaries, and nothing on another turn or thread", async () => {
  const ctx = setupTest();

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

  const forgotten = await host.client.call('conversation.forget', {
    messageID: '2d6b4e3a-0c8f-4a5d-9b43-3e9f7a1c2d02',
  });

  const states = host.readPayloadStates();

  expect(forgotten).toStrictEqual({ kind: 'done', value: { kind: 'forgotten', sources: [] } });

  expect(
    [
      '2d6b4e3a-0c8f-4a5d-9b43-3e9f7a1c2d01',
      '2d6b4e3a-0c8f-4a5d-9b43-3e9f7a1c2d02',
      '2d6b4e3a-0c8f-4a5d-9b43-3e9f7a1c2d03',
      '2d6b4e3a-0c8f-4a5d-9b43-3e9f7a1c2d04',
      '2d6b4e3a-0c8f-4a5d-9b43-3e9f7a1c2d05',
    ].map((eventID) => states.get(eventID)),
  ).toStrictEqual(['erased', 'erased', 'present', 'erased', 'present']);
});

test('it forgets the records of the report an imported turn delivered', async () => {
  const ctx = setupTest();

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

  await host.client.call('conversation.forget', {
    messageID: '3e7c5f4b-1d9a-4b6e-8c54-4fa08b2d3e03',
  });

  const states = host.readPayloadStates();

  expect(
    [
      '3e7c5f4b-1d9a-4b6e-8c54-4fa08b2d3e01',
      '3e7c5f4b-1d9a-4b6e-8c54-4fa08b2d3e02',
      '3e7c5f4b-1d9a-4b6e-8c54-4fa08b2d3e03',
    ].map((eventID) => states.get(eventID)),
  ).toStrictEqual(['erased', 'erased', 'erased']);
});

test("it forgets another feature's imported copy that names the turn, and keeps that feature's other events", async () => {
  const ctx = setupTest();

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
          target: { type: 'conversation.message', id: '4f8d6a5c-2e0b-4c7f-9d65-5ab19c3e4f01' },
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

  await host.client.call('conversation.forget', {
    messageID: '4f8d6a5c-2e0b-4c7f-9d65-5ab19c3e4f01',
  });

  const states = host.readPayloadStates();

  expect(
    ['4f8d6a5c-2e0b-4c7f-9d65-5ab19c3e4f02', '4f8d6a5c-2e0b-4c7f-9d65-5ab19c3e4f03'].map(
      (eventID) => states.get(eventID),
    ),
  ).toStrictEqual(['erased', 'present']);
});

test('it reads a forgotten imported turn the same after a projection rebuild', async () => {
  const ctx = setupTest();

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

  await first.client.call('conversation.forget', {
    messageID: '5a9e7b6d-3f1c-4d8a-8e76-6bc2ad4f5a01',
  });

  const live = await first.client.call('conversation.read', {});

  await first.stop();

  ctx.staleProjections();

  const second = await ctx.startHost();
  const rebuilt = await second.client.call('conversation.read', {});

  expect(rebuilt).toStrictEqual(live);
});

test("it forgets another feature's imported copy of the thread's context when the owner forgets any turn of it", async () => {
  const ctx = setupTest();

  await ctx.importV1([
    {
      eventID: '6b0f8c7e-4a2d-4e9b-9f87-7cd3be5a6b01',
      atMs: 1_700_000_000_000,
      actor: 'owner',
      kind: 'owner_message',
      thread: 'conversation',
      content: {
        kind: 'present',
        payload: { fields: { text: 'Feed the cat at six.' }, payload: {} },
      },
    },
    {
      eventID: '6b0f8c7e-4a2d-4e9b-9f87-7cd3be5a6b02',
      atMs: 1_700_000_100_000,
      actor: 'system',
      kind: 'memory.compacted',
      thread: 'loop',
      references: [
        { role: 'copies', target: { type: 'conversation.context', id: 'conversation' } },
      ],
      content: { kind: 'present', payload: { summary: 'The cat eats at six.' } },
    },
  ]);

  const host = await ctx.startHost();

  await host.client.call('conversation.forget', {
    messageID: '6b0f8c7e-4a2d-4e9b-9f87-7cd3be5a6b01',
  });

  expect(host.readPayloadStates().get('6b0f8c7e-4a2d-4e9b-9f87-7cd3be5a6b02')).toBe('erased');
});

test('it shows no reply that v1 voided, and erases that reply when the owner forgets a turn of its thread', async () => {
  const ctx = setupTest();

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
  const read = await host.client.call('conversation.read', {});

  await host.client.call('conversation.forget', {
    messageID: '7c1a9d8f-5b3e-4fa0-8a98-8de4cf6b7c01',
  });

  invariant(read.kind === 'done', 'the owner reads the conversation');

  expect({
    readIDs: read.value.map((message) => message.messageID),
    withdrawn: host.readPayloadStates().get('7c1a9d8f-5b3e-4fa0-8a98-8de4cf6b7c02'),
  }).toStrictEqual({
    readIDs: ['7c1a9d8f-5b3e-4fa0-8a98-8de4cf6b7c01'],
    withdrawn: 'erased',
  });
});
