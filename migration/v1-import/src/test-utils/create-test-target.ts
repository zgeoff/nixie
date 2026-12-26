import { readFileSync } from 'node:fs';
import { EVENTS_OWNER, openEventLog, openLocalKeyRing } from '@heynixie/events';
import type { Store } from '@heynixie/storage';
import { openSqliteStore } from '@heynixie/store-sqlite';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import type { ConversionResult } from '../extension/types.ts';
import type {
  Creation,
  ImportSummary,
  ImportTarget,
  ImportedActor,
  StagedTarget,
} from '../run/types.ts';
import { openTestFiles } from './open-test-files.ts';

interface TestAct {
  readonly role: 'owner' | 'assistant';
  readonly operation: string;
  readonly input: unknown;
}

export interface TestTargetOptions {
  // Answers each act in the conversion window, as the distribution's operations and policy would.
  readonly answer?: (act: TestAct) => ConversionResult;

  // Refuses the conversion window itself, as a host that cannot start would.
  readonly refuseConversion?: string;

  // Refuses activation, as the kernel does when the store is no longer staged.
  readonly refuseActivation?: string;

  // Fails to close what staging opened, as a search index that will not close would.
  readonly failClose?: string;

  // Fails the opened store's close after it closes, as a store whose last checkpoint fails would.
  readonly failStoreClose?: string;
}

export interface TestTarget extends ImportTarget {
  // What each staged store kept: its actors and, once activated, its summary.
  readonly staged: readonly {
    readonly actors: readonly ImportedActor[];
    readonly activated: ImportSummary | null;
  }[];

  // Every act in the conversion window, in order.
  readonly acts: readonly TestAct[];

  // How many times the import closed the target.
  readonly closes: { readonly count: number };
}

type Created = Awaited<ReturnType<ImportTarget['create']>>;

interface StagedEntry {
  actors: readonly ImportedActor[];
  activated: ImportSummary | null;
}

// A stand-in for the kernel's installation: the real store and event log with no feature, the key
// ring bound, the conversion window answered by `answer`, and activation kept in memory. It closes
// the store it was given, as the kernel does.
export function createTestTarget(options: TestTargetOptions = {}): TestTarget {
  const staged: StagedEntry[] = [];
  const acts: TestAct[] = [];
  const closes = { count: 0 };

  const runCreation = async (creation: Creation): Promise<Created> => {
    const store = creation.store;
    const keyRing = creation.keyRing;

    const migrated = await store.runMigrations([EVENTS_OWNER], 0);

    if (migrated.kind === 'refused') {
      return { kind: 'refused', detail: `migrate: ${migrated.detail}` };
    }

    const log = openEventLog({
      keyRing,
      ids: { uuid: () => crypto.randomUUID() },
      projections: [],
      inMemory: [],
    });

    await store.withWriteTransaction((tx) => log.bindKeyRing(tx));

    const entry: StagedEntry = { actors: creation.actors, activated: null };

    staged.push(entry);

    const target = buildStagedTarget(store, log, options, acts);

    await creation.writeHistory(target);

    const summary = await creation.writeDefinitions(target);

    if (options.refuseActivation !== undefined) {
      return { kind: 'refused', detail: options.refuseActivation };
    }

    entry.activated = summary;

    return { kind: 'created', installationID: crypto.randomUUID() };
  };

  return {
    staged,
    acts,
    closes,
    close: () => {
      closes.count += 1;

      return options.failClose === undefined
        ? Promise.resolve([])
        : Promise.reject(new Error(options.failClose));
    },
    openKeyRing: (rootKeyPath) => ({
      kind: 'opened',
      keyRing: openLocalKeyRing(new Uint8Array(readFileSync(rootKeyPath))),
    }),
    openStore: async (path) => {
      const opened = await openSqliteStore(path, {
        log: throwHookFailure,
      });

      if (opened.kind !== 'opened') {
        return { kind: 'refused', detail: opened.kind };
      }

      const failure = options.failStoreClose;

      if (failure === undefined) {
        return opened;
      }

      const store = opened.store;

      return {
        kind: 'opened',
        store: {
          ...store,
          close: async () => {
            await store.close();

            throw new Error(failure);
          },
        },
      };
    },
    openFiles: openTestFiles,
    create: async (creation) => {
      try {
        return await runCreation(creation);
      } finally {
        await creation.store.close();
      }
    },
  };
}

function buildStagedTarget(
  store: Store,
  log: ReturnType<typeof openEventLog>,
  options: TestTargetOptions,
  acts: TestAct[],
): StagedTarget {
  const answer = options.answer ?? (() => ({ kind: 'done', value: null }));

  return {
    generatedActors: [],
    write: (work) => store.withWriteTransaction((tx) => work(tx, log)),
    read: (work) => store.withReadTransaction((tx) => work(tx, log)),
    convert: async (work) => {
      if (options.refuseConversion !== undefined) {
        return { kind: 'refused', detail: options.refuseConversion };
      }

      const value = await work({
        act: (role, operation, input) => {
          acts.push({ role, operation, input });

          return Promise.resolve(answer({ role, operation, input }));
        },
      });

      return { kind: 'converted', value };
    },
  };
}
