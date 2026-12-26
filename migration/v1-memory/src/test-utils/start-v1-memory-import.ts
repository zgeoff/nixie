import { onTestFinished } from 'bun:test';
import { createTestConversation } from '@heynixie/conversation/test-utils';
import type { JsonObject } from '@heynixie/events';
import { openEventLog, openLocalKeyRing } from '@heynixie/events';
import { importEvents } from '@heynixie/events/import';
import { seedStaleProjections } from '@heynixie/events/test-utils';
import { allowAll, listOwnerSchemas, openInstallation, startHost } from '@heynixie/kernel';
import type { ScrubPayload, SubjectID } from '@heynixie/kernel';
import {
  activateImport,
  buildTestCapabilities,
  createTestIDs,
  manualClock,
  stageImport,
} from '@heynixie/kernel/test-utils';
import { memory } from '@heynixie/memory';
import { buildTestPorts, readRecalled } from '@heynixie/memory/test-utils';
import { search } from '@heynixie/search';
import { createTestStore } from '@heynixie/storage/test-utils';
import { openKeywordIndex } from '@heynixie/store-sqlite';
import { v1Conversation } from '@heynixie/v1-conversation';
import type { Mismatch, Refusal, StagedStore } from '@heynixie/v1-import/extension';
import type { buildV1Record } from '@heynixie/v1-import/test-utils';
import { createNoFiles, createV1TestSource } from '@heynixie/v1-import/test-utils';
import invariant from 'tiny-invariant';
import { v1Memory } from '../v1-memory.ts';
import { buildV1MemorySQL } from './build-v1-memory-sql.ts';
import type { V1MemoryTables } from './build-v1-memory-sql.ts';
import { createV1KeyStore } from './create-v1-key-store.ts';

// One v1 record as the general importer stages it in history before any feature runs.
interface V1HistoryRecord {
  readonly sequence: number;
  readonly actor: 'owner' | 'assistant' | 'system';
  readonly kind: string;

  // the v1 thread, or null for a record on no thread
  readonly thread: string | null;
  readonly content:
    | { readonly kind: 'present'; readonly payload: JsonObject }
    | { readonly kind: 'erased'; readonly erasedAtMs: number };
}

export interface V1MemoryImportInput {
  readonly history: readonly V1HistoryRecord[];

  // v1's own memory records, such as pins and subject marks
  readonly records: readonly ReturnType<typeof buildV1Record>[];
  readonly tables: V1MemoryTables;
}

export interface V1MemoryImport {
  readonly refusals: readonly Refusal[];
  readonly report: Awaited<ReturnType<ReturnType<typeof v1Memory>['run']>> | null;
  readonly mismatches: readonly Mismatch[];
}

interface ItemEdit {
  readonly item: string;
  readonly version: number;
  readonly text: string;
}

// A recall by plain item IDs, by a query, or both.
interface RecallInput {
  readonly includeHistory?: boolean;
  readonly items?: readonly string[];
  readonly query?: string;
}

const OWNER = { role: 'owner', id: 'owner-1', label: 'Owner' } as const;
const ASSISTANT = { role: 'assistant', id: 'assistant-1', label: 'Assistant' } as const;
const SYSTEM_ID = 'system/history';

// Stages a store on the real kernel with conversation and memory, imports a synthetic v1 source
// through the conversation and memory importers as the general importer runs them, and starts the
// imported store as nixie would.
export async function startV1MemoryImport() {
  const keys = createV1KeyStore();
  const built = buildParts();

  const store = await createTestStore(
    listOwnerSchemas([
      ...built.features,
      ...built.services.flatMap((service) => service.owner ?? []),
    ]),
  );

  const keyRing = openLocalKeyRing(Uint8Array.from({ length: 32 }, (_, index) => index + 11));

  const log = openEventLog({
    keyRing,
    ids: { uuid: () => crypto.randomUUID() },
    projections: [],
    inMemory: [],
  });

  const clock = manualClock(1_900_000_000_000);
  const ids = createTestIDs();

  const historyIDs = new Map<number, string>();

  const eventIDOf = (sequence: number) => {
    const known = historyIDs.get(sequence) ?? crypto.randomUUID();

    historyIDs.set(sequence, known);

    return known;
  };

  const kept = { ...store, close: () => Promise.resolve() };
  const opening = { keyRing, clock, ids, roles: { owner: 'Owner', assistant: 'Assistant' } };

  const roles = [
    { role: 'owner', label: 'Owner' },
    { role: 'assistant', label: 'Assistant' },
  ];

  const searching = search.create({ openKeywordIndex, encoder: null, report: () => {} });

  onTestFinished(() => searching.close());

  const buildPlan = () => {
    const parts = buildParts();
    const features = parts.features;
    const services = [searching, ...parts.services] as const;

    return {
      features,
      services,
      capabilities: buildTestCapabilities(features, services),
      policy: allowAll,
      policyTimeoutMs: 5000,
      yourActorID: OWNER.id,
      whenUnknown: { read: 'fail' as const, change: 'ask' as const },
      scrubText: (text: string) => text,
      scrubPayload: (event: Parameters<ScrubPayload>[0]) => event.payload,
      outbox: () => Promise.resolve({ kind: 'delivered' as const }),
      log: () => {},
    };
  };

  const staging = buildPlan();

  const staged = await stageImport(kept, {
    ...opening,
    features: staging.features,
    services: staging.services,
    importedActors: [OWNER, ASSISTANT],
  });

  invariant(staged.kind === 'staged', `the store stages: ${JSON.stringify(staged)}`);

  const target: StagedStore = {
    write: (work) => store.withWriteTransaction((tx) => work(tx, log)),
    read: (work) => store.withReadTransaction((tx) => work(tx, log)),
    eventIDOf,
    fingerprint: () => '',
    files: createNoFiles(),
    actors: { ownerID: OWNER.id, assistantID: ASSISTANT.id, systemID: SYSTEM_ID },
  };

  const actorIDs = { owner: OWNER.id, assistant: ASSISTANT.id, system: SYSTEM_ID };

  return {
    keys,
    eventIDOf,

    // Checks a v1 source built from the given tables, with one memory table dropped.
    checkWithoutTable: (tables: V1MemoryTables, dropped: string) => {
      const testSource = createV1TestSource({
        records: [],
        extraSQL: [...buildV1MemorySQL(tables), `DROP TABLE ${dropped}`],
      });

      onTestFinished(() => {
        testSource.close();
      });

      return v1Memory().check({ ...testSource.source, openSealed: keys.openSealed });
    },

    importV1: async (input: V1MemoryImportInput): Promise<V1MemoryImport> => {
      await store.withWriteTransaction(async (tx) => {
        await log.bindKeyRing(tx);

        const imported = await importEvents(
          tx,
          log,
          input.history.map((record) => {
            const eventID = eventIDOf(record.sequence);

            return {
              eventID,
              seq: record.sequence,
              clear: { v1: { sequence: record.sequence, kind: record.kind } },
              atMs: record.sequence * 1000,
              actorID: actorIDs[record.actor],
              kind: `history.${record.kind}`,
              subject:
                record.thread === null
                  ? { type: 'history.record', id: eventID }
                  : { type: 'history.thread', id: record.thread },
              references: [],
              content: record.content,
            };
          }),
        );

        invariant(imported.kind === 'imported', `the history imports: ${JSON.stringify(imported)}`);
      });

      const testSource = createV1TestSource({
        records: input.records,
        extraSQL: buildV1MemorySQL(input.tables),
      });

      onTestFinished(() => {
        testSource.close();
      });

      const source = { ...testSource.source, openSealed: keys.openSealed };
      const importer = v1Memory();

      const refusals = await importer.check(source);

      if (refusals.length > 0) {
        return { refusals, report: null, mismatches: [] };
      }

      const conversationImporter = v1Conversation();

      await conversationImporter.run(source, target);

      const report = await importer.run(source, target);

      const mismatches = [
        ...(await conversationImporter.verify(source, target)),
        ...(await importer.verify(source, target)),
      ];

      await activateImport(
        { store, clock, actors: roles },
        { sourceFingerprint: 'synthetic', manifest: {} },
      );

      return { refusals, report, mismatches };
    },

    staleProjections: () => seedStaleProjections(store),

    // Who the staged log says retired the item, by v1 role, or null when nothing retired it.
    readRetiredBy: (itemID: string) =>
      store.withReadTransaction(async (tx) => {
        const events = await log.read(tx, { subject: { type: 'memory.item', id: itemID } });

        const retired = events.find((event) => event.kind === 'memory.item-retired');
        const role = Object.entries(actorIDs).find(([, id]) => id === retired?.actorID);

        return role?.[0] ?? null;
      }),
    readStoreText: () => new TextDecoder('latin1').decode(store.readBytes()),

    // Starts the imported store with fresh feature objects, so only what the store holds survives.
    startHost: async () => {
      const installation = await openInstallation(kept, {
        ...opening,
        rootKeyTexts: [],
        beforeUpgrade: null,
        endUpgrade: null,
      });

      invariant(installation.kind === 'opened', `opens: ${JSON.stringify(installation)}`);

      const started = await startHost(installation, buildPlan());

      invariant(
        started.kind === 'started',
        `the imported store starts: ${JSON.stringify(started)}`,
      );

      const host = started.host;

      onTestFinished(() => host.stop({ graceMs: 0 }));

      const owner = host.capability(OWNER, [
        'memory.recall',
        'memory.edit',
        'conversation.read',
        'conversation.forget',
      ]);

      return {
        stop: () => host.stop({ graceMs: 0 }),
        owner: {
          ...owner,

          editItem: (input: ItemEdit) => {
            const { item, ...edit } = input;
            const [itemID] = toItemIDs([item]);

            invariant(itemID !== undefined, 'one item to edit');

            return owner.act('memory.edit', { ...edit, itemID });
          },

          // The items a recall returns, for a recall the test expects to answer.
          recallItems: async (input: RecallInput) => {
            const read = await owner.act('memory.recall', {
              includeHistory: input.includeHistory ?? false,
              ...(input.query === undefined ? {} : { query: input.query }),
              ...(input.items === undefined ? {} : { itemIDs: toItemIDs(input.items) }),
            });

            invariant(read.kind === 'done', `the recall answers: ${JSON.stringify(read)}`);

            return readRecalled(read).items;
          },
        },
      };
    },
  };
}

function buildParts() {
  const conversing = createTestConversation({ ownerID: OWNER.id, assistantID: ASSISTANT.id });

  const memoryFeature = memory({
    ...buildTestPorts(),
    isOwner: (actor) => actor.id === OWNER.id,
    ownerName: 'Robin',
  }).feature;

  return {
    features: [...conversing.features, memoryFeature] as const,
    services: conversing.services,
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
