import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { install, start } from '@heynixie/core';
import type { CallResult, Client, EventEnvelope, InputOf, OutputOf } from '@heynixie/core';
import type { ManualClock } from '@heynixie/core/test-utils';
import { openLocalKeyRing } from '@heynixie/events';
import { seedDamagedPayload } from '@heynixie/events/test-utils';
import { notebook } from '@heynixie/notebook';
import type { NotebookOperations } from '@heynixie/notebook';
import { openSqliteStore } from '@heynixie/store-sqlite';

export interface NotebookTestbedOptions {
  readonly clock: ManualClock;
}

export interface RestartOptions {
  // A new projection version makes start reset the notebook projection and replay the log.
  readonly projectionVersion?: string;
}

type OperationName = keyof NotebookOperations & string;

const NOTEBOOK_OPERATIONS = [
  'notebook.write',
  'notebook.edit',
  'notebook.read',
  'notebook.list',
  'notebook.find',
  'notebook.versions',
  'notebook.link',
  'notebook.retire',
  'notebook.forget',
] as const satisfies readonly OperationName[];

// The notebook alone, on a SQLite file in a fresh temp folder, with an owner and an assistant and
// a policy that allows every call, so each test sees only what the notebook itself decides.
export async function startNotebook(options: NotebookTestbedOptions) {
  const folder = mkdtempSync(join(tmpdir(), 'notebook-testbed-'));
  const dataPath = join(folder, 'nixie.db');
  const rootKey = crypto.getRandomValues(new Uint8Array(32));
  const actors = installNotebook(dataPath, rootKey, options);

  let running = await openRunning({ dataPath, rootKey, options, restart: {} });

  const owner = () => running.client(actors.owner, NOTEBOOK_OPERATIONS);
  const assistant = () => running.client(actors.assistant, NOTEBOOK_OPERATIONS);

  return {
    actors,
    owner,
    assistant,

    // Calls an operation as the owner and returns its output, or throws when core did not run it.
    asOwner: <Name extends OperationName>(name: Name, input: InputOf<NotebookOperations[Name]>) =>
      readDone(owner(), name, input),
    asAssistant: <Name extends OperationName>(
      name: Name,
      input: InputOf<NotebookOperations[Name]>,
    ) => readDone(assistant(), name, input),
    readHistory: (): readonly EventEnvelope[] => running.history({ limit: 1000 }),
    restart: async (restart: RestartOptions = {}) => {
      await running.stop();

      running = await openRunning({ dataPath, rootKey, options, restart });
    },

    // Waits for background work, then returns as text every file SQLite keeps beside the store
    // while the host runs: the database, its write-ahead log, shared memory and any journal.
    readStoreText: async (): Promise<string> => {
      await running.idle();

      return readStoreFilesText(folder);
    },

    // Flips one bit of an event's sealed payload on disk, as damage would, with the host stopped,
    // then starts the host again.
    damagePayload: async (eventID: string) => {
      await running.stop();

      const opened = openSqliteStore(dataPath);

      if (opened.kind !== 'opened') {
        throw new Error(`could not open the store: ${opened.kind}`);
      }

      try {
        seedDamagedPayload(opened.store, eventID);
      } finally {
        opened.store.close();
      }

      running = await openRunning({ dataPath, rootKey, options, restart: {} });
    },
    stop: async () => {
      await running.stop();

      rmSync(folder, { recursive: true, force: true });
    },
  };
}

function installNotebook(dataPath: string, rootKey: Uint8Array, options: NotebookTestbedOptions) {
  const opened = openSqliteStore(dataPath);

  if (opened.kind !== 'opened') {
    throw new Error(`could not open the store: ${opened.kind}`);
  }

  try {
    const installed = install(
      {
        store: opened.store,
        keyRing: openLocalKeyRing(rootKey),
        features: createFeatures({}),
        clock: options.clock,
      },
      [{ role: 'owner' }, { role: 'assistant' }],
    );

    const [owner, assistant] = installed.kind === 'installed' ? installed.actors : [];

    if (owner === undefined || assistant === undefined) {
      throw new Error(`install ended ${JSON.stringify(installed)}`);
    }

    return { owner, assistant };
  } finally {
    opened.store.close();
  }
}

function createFeatures(restart: RestartOptions) {
  const feature = notebook();

  const projections = (feature.projections ?? []).map((projection) => ({
    owner: projection.owner,
    name: projection.name,
    version: restart.projectionVersion ?? projection.version,
    kinds: projection.kinds,
    reset: projection.reset,
    apply: projection.apply,
    forget: projection.forget,
  }));

  return [{ ...feature, projections }] as const;
}

interface RunningPlan {
  readonly dataPath: string;
  readonly rootKey: Uint8Array;
  readonly options: NotebookTestbedOptions;
  readonly restart: RestartOptions;
}

const ALLOW_ALL = Object.fromEntries(NOTEBOOK_OPERATIONS.map((name) => [name, allowCall]));

async function openRunning(plan: RunningPlan) {
  const started = await start(async (scope) => {
    const store = await scope.open('store', () => {
      const opened = openSqliteStore(plan.dataPath);

      if (opened.kind !== 'opened') {
        throw new Error(`could not open the store: ${opened.kind}`);
      }

      return opened.store;
    });

    return {
      store,
      keyRing: openLocalKeyRing(plan.rootKey),
      features: createFeatures(plan.restart),
      policy: ALLOW_ALL,
      clock: plan.options.clock,
    };
  });

  if (started.kind !== 'running') {
    throw new Error(`start failed at ${started.step}: ${started.error}`);
  }

  return started;
}

function allowCall() {
  return { kind: 'allow' } as const;
}

async function readDone<Name extends OperationName>(
  client: Client<NotebookOperations>,
  name: Name,
  input: InputOf<NotebookOperations[Name]>,
): Promise<OutputOf<NotebookOperations[Name]>> {
  const result: CallResult<OutputOf<NotebookOperations[Name]>> = await client.call(name, input);

  if (result.kind !== 'done') {
    throw new Error(`${name} ended ${JSON.stringify(result)}`);
  }

  return result.value;
}

function readStoreFilesText(folder: string): string {
  return readdirSync(folder)
    .filter((name) => name.startsWith('nixie.db'))
    .map((name) => readFileSync(join(folder, name)).toString('latin1'))
    .join('');
}
