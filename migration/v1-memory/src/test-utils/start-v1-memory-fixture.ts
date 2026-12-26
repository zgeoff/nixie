import { onTestFinished } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTestConversation } from '@heynixie/conversation/test-utils';
import { openLocalKeyRing } from '@heynixie/events';
import type { SubjectID } from '@heynixie/kernel';
import { memory } from '@heynixie/memory';
import type { RecalledItem } from '@heynixie/memory';
import { buildTestPorts } from '@heynixie/memory/test-utils';
import { search } from '@heynixie/search';
import { openKeywordIndex } from '@heynixie/store-sqlite';
import { v1Conversation } from '@heynixie/v1-conversation';
import { runImport } from '@heynixie/v1-import';
import {
  createKernelTestTarget,
  createV1Source,
  openTargetStore,
  seedNewestV1Schema,
} from '@heynixie/v1-import/test-utils';
import invariant from 'tiny-invariant';
import { v1Memory } from '../v1-memory.ts';
import { buildV1MemorySQL } from './build-v1-memory-sql.ts';
import type { V1MemoryTables } from './build-v1-memory-sql.ts';

// A recall by plain item IDs, by a query, or both.
interface RecallInput {
  readonly items?: readonly string[];
  readonly query?: string;
}

interface SourceFiles {
  readonly sourceDir: string;
  readonly keyFile: string;
  readonly fingerprintFile: string;
  readonly filesDir: string;
}

// Runs the whole import, as nixie's import command does, over a v1 source on disk, with the
// conversation and memory importers on the real kernel, and starts the imported file as nixie
// would, with fresh feature objects, so only what the file holds survives.
export function startV1MemoryFixture() {
  const folder = mkdtempSync(join(tmpdir(), 'v1-memory-fixture-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const targetPath = join(folder, 'v2', 'nixie.db');
  const targetKeyFile = join(folder, 'target.key');

  // One target for the import and every start, because a fresh test ID sequence would draw the key
  // IDs the import already used. Each start still gets fresh features.
  const searching = search.create({ openKeywordIndex, encoder: null, report: () => {} });

  onTestFinished(() => searching.close());

  const kernel = createKernelTestTarget({
    build: (actors) => {
      const conversing = createTestConversation({
        ownerID: actors.owner.id,
        assistantID: actors.assistant.id,
      });

      return {
        features: [
          ...conversing.features,
          memory({
            ...buildTestPorts(),
            isOwner: (actor) => actor.id === actors.owner.id,
            ownerName: 'Robin',
          }).feature,
        ] as const,
        services: [searching, ...conversing.services],
      };
    },
  });

  mkdirSync(join(folder, 'v2'));
  writeFileSync(targetKeyFile, new Uint8Array(32).fill(5));

  const runOn = (files: SourceFiles) =>
    runImport(
      { ...files, targetPath, targetKeyFile },
      [v1Conversation(), v1Memory()],
      kernel.target,
    );

  return {
    // The stopped v1 data folder that v1's own memory store wrote, under a synthetic deployment
    // key that opens nothing else.
    importFixture: () => {
      const fixtureDir = join(import.meta.dir, '..', 'fixtures', 'v1-generated');
      const sourceDir = join(folder, 'v1-generated');

      mkdirSync(sourceDir);

      const digests = ['nixie.db', 'keys.db'].map((name) => {
        const path = join(sourceDir, name);
        const packed = readFileSync(join(fixtureDir, `${name}.gz`));

        writeFileSync(path, Bun.gunzipSync(packed));

        if (name === 'nixie.db') {
          seedNewestV1Schema(path);
        }

        const bytes = readFileSync(path);

        return `${new Bun.CryptoHasher('sha256').update(bytes).digest('hex')}  ${name}\n`;
      });

      const fingerprintFile = join(folder, 'v1-generated.sha256');

      writeFileSync(fingerprintFile, digests.join(''));

      return runOn({
        sourceDir,
        keyFile: join(fixtureDir, 'deployment.key'),
        fingerprintFile,
        filesDir: join(folder, 'files'),
      });
    },

    // A synthetic v1 source on disk with the given memory tables beside its history.
    importTables: async (tables: V1MemoryTables) => {
      const files = await createV1Source(folder, {
        deploymentKeyText: Buffer.from(new Uint8Array(32).fill(7)).toString('base64'),
        withErasure: false,
        extraSQL: buildV1MemorySQL(tables),
      });

      return runOn(files);
    },

    listTargetFiles: () => readdirSync(join(folder, 'v2')),

    // Every file in the target folder, so a write-ahead log is read too.
    readTargetText: () =>
      readdirSync(join(folder, 'v2'))
        .map((name) => new TextDecoder('latin1').decode(readFileSync(join(folder, 'v2', name))))
        .join(''),

    startImported: async () => {
      const opened = await openTargetStore(targetPath);

      invariant(opened.kind === 'opened', 'the imported store opens');

      const store = opened.store;

      const started = await kernel.startImported(
        { ...store, close: () => Promise.resolve() },
        openLocalKeyRing(new Uint8Array(32).fill(5)),
      );

      invariant(
        started.kind === 'started',
        `the imported store starts: ${JSON.stringify(started)}`,
      );

      // A restart opens the file again, so stopping closes the store, once.
      let isStopped = false;

      const stop = async () => {
        if (!isStopped) {
          isStopped = true;

          await started.host.stop({ graceMs: 0 });
          await store.close();
        }
      };

      onTestFinished(stop);

      const importedOwner = started.host.actors.get('owner');

      invariant(importedOwner !== undefined, 'the import kept the owner');

      const client = started.host.capability(importedOwner, ['memory.recall', 'conversation.read']);

      return {
        stop,

        readMessages: async () => {
          const read = await client.act('conversation.read', {});

          invariant(read.kind === 'done', `the conversation reads: ${JSON.stringify(read)}`);

          return read.value;
        },

        recallItems: async (
          input: RecallInput,
        ): Promise<{ readonly items: readonly RecalledItem[] }> => {
          const read = await client.act('memory.recall', {
            ...(input.query === undefined ? {} : { query: input.query }),
            ...(input.items === undefined ? {} : { itemIDs: toItemIDs(input.items) }),
            includeRetired: true,
          });

          invariant(
            read.kind === 'done' && read.value.kind === 'recalled',
            `the recall answers: ${JSON.stringify(read)}`,
          );

          return read.value;
        },
      };
    },
  };
}

function toItemIDs(ids: readonly string[]): SubjectID<'memory.item'>[] {
  return ids.map((id) => {
    invariant(isItemID(id), 'a memory item ID is never empty');

    return id;
  });
}

function isItemID(id: string): id is SubjectID<'memory.item'> {
  return id !== '';
}
