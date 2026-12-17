import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { stageImport } from '@heynixie/core/import';
import { manualClock } from '@heynixie/core/test-utils';
import type { JsonObject } from '@heynixie/events';
import { importEvents } from '@heynixie/events/import';
import { buildScriptedProvider } from '@heynixie/model-loop/test-utils';
import type { ScriptedReply } from '@heynixie/model-loop/test-utils';
import { buildNixieFeatures, openNixieKeyRing, startNixie } from '@heynixie/nixie';
import { openKeywordIndex, openSqliteStore } from '@heynixie/store-sqlite';
import { v1Conversation } from '@heynixie/v1-conversation';
import type { StagedStore, V1Source } from '@heynixie/v1-import/extension';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { v1Loop } from './v1-loop.ts';

interface HistoryRecord {
  readonly actor: 'owner' | 'assistant' | 'system';
  readonly kind: string;
  readonly atMs: number;
  readonly content:
    | { readonly kind: 'present'; readonly payload: JsonObject }
    | { readonly kind: 'erased'; readonly erasedAtMs: number };
}

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'v1-loop-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const config = { dataPath: join(folder, 'nixie.db'), rootKeyPath: join(folder, 'root.key') };

  writeFileSync(config.rootKeyPath, crypto.getRandomValues(new Uint8Array(32)));

  const actors = {
    ownerID: crypto.randomUUID(),
    assistantID: crypto.randomUUID(),
    systemID: 'system/history',
  };

  const source: V1Source = {
    head: { recordedAtMs: 0 },
    all: () => {
      throw new Error('the loop importer reads no v1 table');
    },
    get: () => {
      throw new Error('the loop importer reads no v1 table');
    },
    openSealed: () => {
      throw new Error('the loop importer opens no sealed value of its own');
    },
  };

  const actorIDs = {
    owner: actors.ownerID,
    assistant: actors.assistantID,
    system: actors.systemID,
  };

  const clock = manualClock(Date.UTC(2031, 2, 4, 9, 0, 0));

  return {
    // Stages a store as the v1 import does, writes the records as v1 history on the conversation
    // thread, runs the conversation importer and then the loop importer, and activates the store.
    importV1: async (records: readonly HistoryRecord[]) => {
      const opened = openSqliteStore(config.dataPath);
      const keyRing = openNixieKeyRing(config.rootKeyPath);
      const keywordIndex = openKeywordIndex();

      invariant(opened.kind === 'opened' && keyRing.kind === 'opened', 'the target opens');

      const store = opened.store;

      onTestFinished(() => {
        store.close();
        keywordIndex.close();
      });

      const staged = stageImport({
        store,
        keyRing: keyRing.keyRing,
        features: buildNixieFeatures({ keywordIndex }),
        clock: systemClock,
      });

      invariant(staged.kind === 'staged', 'the target stages');

      staged.transaction((sql, log) => {
        staged.actor(sql, { actorID: actors.ownerID, role: 'owner' });
        staged.actor(sql, { actorID: actors.assistantID, role: 'assistant' });

        const imported = importEvents(
          sql,
          log,
          records.map((record, index) => ({
            eventID: crypto.randomUUID(),
            open: { v1: { sequence: index + 1, kind: record.kind } },
            atMs: record.atMs,
            actorID: actorIDs[record.actor],
            kind: `history.${record.kind}`,
            subject: { type: 'thread', id: 'conversation' },
            content: record.content,
          })),
        );

        invariant(imported.kind === 'imported', 'the history imports');
      });

      const target: StagedStore = {
        transaction: (work) => staged.transaction(work),
        eventIDOf: () => {
          throw new Error('no importer here names a v1 sequence');
        },
        actors,
      };

      const counts = {};

      for (const importer of [v1Conversation(), v1Loop()]) {
        const report = await importer.run(source, target);

        Object.assign(counts, report.counts);
      }

      const mismatches = await v1Loop().verify(source, target);

      staged.activate({ sourceFingerprint: 'synthetic', counts });
      store.close();

      return { counts, mismatches };
    },

    // Starts nixie on the imported store with a scripted model, and returns the owner's client.
    startModelHost: async (replies: readonly ScriptedReply[]) => {
      const scripted = buildScriptedProvider(replies);

      const model = {
        provider: scripted.provider,
        system: 'Answer briefly.',
        contextWindow: 200_000,
      };

      const started = await startNixie(config, { clock, model });

      invariant(started.kind === 'running', 'the host did not start');
      onTestFinished(() => started.stop());

      const owner = started.actors().find((actor) => actor.role === 'owner');

      invariant(owner, 'no owner actor');

      return {
        client: started.client(owner),
        requests: scripted.requests,
        runTurns: async () => {
          for (let pass = 0; pass < 10; pass += 1) {
            await started.idle();

            clock.advance(500);
          }

          await started.idle();
        },
      };
    },
  };
}

test('it opens the first request after the move with the v1 summary and the messages after it, and runs no old message again', async () => {
  const ctx = setupTest();

  await ctx.importV1([
    {
      actor: 'owner',
      kind: 'owner_message',
      atMs: 1000,
      content: {
        kind: 'present',
        payload: { fields: { text: 'Plant the tulips in October.' }, payload: {} },
      },
    },
    {
      actor: 'assistant',
      kind: 'model.reply',
      atMs: 2000,
      content: {
        kind: 'present',
        payload: { fields: { text: 'I will remind you then.' }, payload: {} },
      },
    },
    {
      actor: 'system',
      kind: 'model.session_summarized',
      atMs: 3000,
      content: {
        kind: 'present',
        payload: {
          fields: { text: 'The owner plans to plant tulips in October.' },
          payload: { throughSequence: 2 },
        },
      },
    },
    {
      actor: 'owner',
      kind: 'owner_message',
      atMs: 4000,
      content: {
        kind: 'present',
        payload: { fields: { text: 'The bulbs are in the shed.' }, payload: {} },
      },
    },
    {
      actor: 'assistant',
      kind: 'model.reply',
      atMs: 5000,
      content: { kind: 'present', payload: { fields: { text: 'Noted.' }, payload: {} } },
    },
  ]);

  const host = await ctx.startModelHost([{ text: 'Water them after planting.' }]);

  await host.client.call('conversation.post', { text: 'When do I water them?' });
  await host.runTurns();

  expect(
    host.requests.map((request) =>
      request.messages.map((message) => (message.role === 'assistant' ? '' : message.text)),
    ),
  ).toStrictEqual([
    [
      expect.stringContaining('The owner plans to plant tulips in October.'),
      [
        'nixie moved to a new version and kept this thread. These are its recent messages, oldest first:',
        '[The owner, 1970-01-01T00:00:04.000Z]\nThe bulbs are in the shed.',
        '[You, 1970-01-01T00:00:05.000Z]\nNoted.',
      ].join('\n\n'),
      'When do I water them?',
    ],
  ]);
});

test('it opens with the recent messages alone when v1 forgot its newest summary', async () => {
  const ctx = setupTest();

  await ctx.importV1([
    {
      actor: 'owner',
      kind: 'owner_message',
      atMs: 1000,
      content: {
        kind: 'present',
        payload: { fields: { text: 'Feed the cat at six.' }, payload: {} },
      },
    },
    {
      actor: 'system',
      kind: 'model.session_summarized',
      atMs: 2000,
      content: { kind: 'erased', erasedAtMs: 2500 },
    },
  ]);

  const host = await ctx.startModelHost([{ text: 'Will do.' }]);

  await host.client.call('conversation.post', { text: 'And the dog?' });
  await host.runTurns();

  expect(
    host.requests.map((request) =>
      request.messages.map((message) => (message.role === 'assistant' ? '' : message.text)),
    ),
  ).toStrictEqual([
    [
      [
        'nixie moved to a new version and kept this thread. These are its recent messages, oldest first:',
        '[The owner, 1970-01-01T00:00:01.000Z]\nFeed the cat at six.',
      ].join('\n\n'),
      'And the dog?',
    ],
  ]);
});

test('it finds the loop events it wrote when it checks the import', async () => {
  const ctx = setupTest();

  const imported = await ctx.importV1([
    {
      actor: 'owner',
      kind: 'owner_message',
      atMs: 1000,
      content: { kind: 'present', payload: { fields: { text: 'Call the plumber.' }, payload: {} } },
    },
  ]);

  expect(imported).toStrictEqual({
    counts: {
      'conversation.messages': 1,
      'conversation.forgotten': 0,
      'conversation.contextRecords': 0,
      'loop.summaries': 0,
      'loop.cursors': 1,
    },
    mismatches: [],
  });
});

test('it refuses a v1 summary with no text', () => {
  const ctx = setupTest();

  const imported = ctx.importV1([
    {
      actor: 'system',
      kind: 'model.session_summarized',
      atMs: 1000,
      content: { kind: 'present', payload: { fields: {}, payload: { throughSequence: 0 } } },
    },
  ]);

  expect(imported).rejects.toThrow(/has no summary or throughSequence/u);
});
