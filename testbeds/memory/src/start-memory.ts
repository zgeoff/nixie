import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { conversation } from '@heynixie/conversation';
import type { ConversationOperations } from '@heynixie/conversation';
import { install, start } from '@heynixie/core';
import type { CallResult, EventEnvelope, InputOf, OutputOf, Verdict } from '@heynixie/core';
import type { ManualClock } from '@heynixie/core/test-utils';
import { openLocalKeyRing } from '@heynixie/events';
import { memory } from '@heynixie/memory';
import type { Encoder, MemoryOperations } from '@heynixie/memory';
import { openKeywordIndex, openSqliteStore } from '@heynixie/store-sqlite';

export interface MemoryTestbedOptions {
  readonly clock: ManualClock;
  readonly encoder?: Encoder;
  readonly pinnedCoreTokens?: number;
  readonly excludedWords?: readonly string[];

  // operations the policy holds for the owner instead of allowing
  readonly heldOperations?: readonly (keyof MemoryOperations)[];
}

type MemoryName = keyof MemoryOperations;

type Operations = MemoryOperations & ConversationOperations;

const OPERATIONS = [
  'memory.remember',
  'memory.edit',
  'memory.retire',
  'memory.restore',
  'memory.pin',
  'memory.forget',
  'memory.recall',
  'memory.context',
  'memory.notices',
  'memory.undo',
  'conversation.post',
  'conversation.read',
  'conversation.forget',
] as const satisfies readonly (keyof Operations)[];

// Memory beside the conversation it cites, on a SQLite file in a fresh temp folder, with the
// store's in-memory keyword index, an owner and an assistant, and a policy that allows every call.
// A restart starts a new process's worth of search state, as a real restart would.
export async function startMemory(options: MemoryTestbedOptions) {
  const folder = mkdtempSync(join(tmpdir(), 'memory-testbed-'));
  const dataPath = join(folder, 'nixie.db');
  const rootKey = crypto.getRandomValues(new Uint8Array(32));
  const actors = installMemory(dataPath, rootKey, options);

  let running = await openRunning(dataPath, rootKey, options);

  const client = (role: 'owner' | 'assistant') => running.client(actors[role], OPERATIONS);

  const call = <Name extends keyof Operations>(
    role: 'owner' | 'assistant',
    name: Name,
    input: InputOf<Operations[Name]>,
  ): Promise<CallResult<OutputOf<Operations[Name]>>> => client(role).call(name, input);

  const readDone = async <Name extends keyof Operations>(
    role: 'owner' | 'assistant',
    name: Name,
    input: InputOf<Operations[Name]>,
  ): Promise<OutputOf<Operations[Name]>> => {
    const result = await call(role, name, input);

    if (result.kind !== 'done') {
      throw new Error(`${name} ended ${JSON.stringify(result)}`);
    }

    return result.value;
  };

  return {
    actors,
    call,
    asOwner: <Name extends MemoryName>(name: Name, input: InputOf<MemoryOperations[Name]>) =>
      readDone('owner', name, input),
    asAssistant: <Name extends MemoryName>(name: Name, input: InputOf<MemoryOperations[Name]>) =>
      readDone('assistant', name, input),

    // Posts a message as the owner and returns the ID of the event that holds it, for citing.
    post: async (text: string) => {
      const posted = await readDone('owner', 'conversation.post', { text });

      const event = running
        .history({ limit: 1000 })
        .findLast((found) => found.subject.id === posted.messageID);

      if (event === undefined) {
        throw new Error(`no event holds message ${posted.messageID}`);
      }

      return { messageID: posted.messageID, eventID: event.eventID };
    },
    forgetMessage: (messageID: string) => readDone('owner', 'conversation.forget', { messageID }),
    settle: (holdID: string, verdict: Verdict) => running.settle(actors.owner, holdID, verdict),
    readHistory: (): readonly EventEnvelope[] => running.history({ limit: 1000 }),

    // Lets every worker run a few more passes: the lapse sweep and the encoder. A woken worker
    // starts its pass on a later tick, so each round yields to the event loop before it waits.
    runWorkers: async () => {
      for (let round = 0; round < 3; round += 1) {
        await running.idle();

        options.clock.advance(60_000);

        await new Promise((resolve) => {
          setTimeout(resolve, 0);
        });
      }

      await running.idle();
    },
    restart: async () => {
      await running.stop();

      running = await openRunning(dataPath, rootKey, options);
    },

    // Waits for background work, then returns as text every file SQLite keeps beside the store.
    readStoreText: async (): Promise<string> => {
      await running.idle();

      return readdirSync(folder)
        .filter((name) => name.startsWith('nixie.db'))
        .map((name) => readFileSync(join(folder, name)).toString('latin1'))
        .join('');
    },
    stop: async () => {
      await running.stop();

      rmSync(folder, { recursive: true, force: true });
    },
  };
}

function installMemory(dataPath: string, rootKey: Uint8Array, options: MemoryTestbedOptions) {
  const opened = openSqliteStore(dataPath);

  if (opened.kind !== 'opened') {
    throw new Error(`could not open the store: ${opened.kind}`);
  }

  try {
    const installed = install(
      {
        store: opened.store,
        keyRing: openLocalKeyRing(rootKey),
        features: createFeatures(options),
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

function createFeatures(options: MemoryTestbedOptions) {
  return [
    conversation(),
    memory({
      keywordIndex: openKeywordIndex(),
      ...(options.encoder === undefined ? {} : { encoder: options.encoder }),
      ...(options.pinnedCoreTokens === undefined
        ? {}
        : { pinnedCoreTokens: options.pinnedCoreTokens }),
      ...(options.excludedWords === undefined ? {} : { excludedWords: options.excludedWords }),
    }),
  ] as const;
}

async function openRunning(dataPath: string, rootKey: Uint8Array, options: MemoryTestbedOptions) {
  const started = await start(async (scope) => {
    const store = await scope.open('store', () => {
      const opened = openSqliteStore(dataPath);

      if (opened.kind !== 'opened') {
        throw new Error(`could not open the store: ${opened.kind}`);
      }

      return opened.store;
    });

    return {
      store,
      keyRing: openLocalKeyRing(rootKey),
      features: createFeatures(options),
      policy: buildPolicy(options),
      clock: options.clock,
    };
  });

  if (started.kind !== 'running') {
    throw new Error(`start failed at ${started.step}: ${started.error}`);
  }

  return started;
}

function buildPolicy(options: MemoryTestbedOptions) {
  const held: readonly string[] = options.heldOperations ?? [];

  return Object.fromEntries(
    OPERATIONS.map((name) => [name, held.includes(name) ? holdCall : allowCall]),
  );
}

function holdCall() {
  return { kind: 'hold', reason: 'the owner approves this change' } as const;
}

function allowCall() {
  return { kind: 'allow' } as const;
}
