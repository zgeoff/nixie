import { onTestFinished } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import type { ScriptedProvider, ScriptedReply } from '@heynixie/agent/test-utils';
import type { CodingService } from '@heynixie/coding';
import { openLocalKeyRing } from '@heynixie/events';
import type { Clock, IDSource } from '@heynixie/kernel';
import { createTestStore } from '@heynixie/storage/test-utils';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import type { NixieCodeRunner } from '../../code/build-code-feature.ts';
import { openNixieHost } from '../../start/open-nixie-host.ts';
import type {
  NixieHost,
  NixieHostDeps,
  NixiePlanOptions,
  OpenedHost,
} from '../../start/open-nixie-host.ts';
import { systemIDs } from '../../start/system-ids.ts';
import { startInlineNixie } from '../../start/test-utils/start-inline-nixie.ts';
import type { NixieModelDeps, NixieScripts } from '../../start/types.ts';
import { buildScriptedModels } from '../../test-utils/build-scripted-models.ts';
import { readInstalledStore } from '../../test-utils/read-installed-store.ts';
import { writeInstalledStore } from '../../test-utils/write-installed-store.ts';
import { makeStopHost } from './make-stop-host.ts';
import type { HeldHost } from './make-stop-host.ts';

export interface AssistantTestHost {
  readonly nixie: NixieHost;
  readonly scripted: ScriptedProvider;

  // The model of the profile each request went to, in order.
  readonly usedModels: readonly string[];

  // The model binding the host started with, for a restart on the same folder.
  readonly model: NixieModelDeps;

  // The test's own folder, which holds the store and the root key, or nothing with a store in memory.
  readonly folder: string;

  // The host's clock, for a restart that keeps the time the test moved it to.
  readonly clock: Clock;

  // Moves the host's clock on, which otherwise runs with the system's.
  readonly advanceClock: (durationMs: number) => void;

  // Takes the host that a test started again on the same folder, after it stopped the one before.
  // The cleanups then stop this one, before the folder goes.
  readonly replaceHost: (nixie: NonNullable<HeldHost['nixie']>) => void;
}

export interface AssistantTestHostOptions {
  // How long the conversation idles before the clock wakes it. Left out, the clock stays off.
  readonly wakeAfterMs?: number;

  // The least time between two times of a repeating reminder. Left out, it is the product's default.
  readonly remindersMinGapMinutes?: number;

  // Where the model's code runs. Left out, every code run refuses.
  readonly codeRunner?: NixieCodeRunner;

  // The way to a coding service. Left out, none can be connected.
  readonly codingService?: CodingService;

  // Where the model's scripts replay. Left out, the model gets no execute.
  readonly scripts?: NixieScripts;

  // The time the host's clock starts at, which then runs with the system's. Left out, it starts now.
  readonly startAtMs?: number;

  // Whether the host's clock stands still until the test moves it, so a slow machine changes no time
  // the model reads. Each sleep still takes as long as it says. Left out, the clock runs on.
  readonly isClockStill?: true;

  // Where the host draws its IDs. Left out, they are random.
  readonly ids?: IDSource;

  // Whether the store stays in memory, on the test's own thread, for a test of what the model reads
  // that needs no file. Left out, the host opens the store as a real start does.
  readonly isStoreInMemory?: true;

  // The open pages that follow the host. Left out, nobody watches.
  readonly live?: NixieHostDeps['live'];

  // The data file of a host that stopped, to carry on from in memory. Left out, the host starts on a
  // fresh install.
  readonly storeBytes?: Uint8Array;

  // Takes each cleanup, to run in order, from a host that starts outside a test. Left out, the end
  // of the test runs them.
  readonly addCleanup?: (cleanup: () => void | Promise<void>) => void;

  // The IANA zone the host reads local times in, until a message carries one. Left out, it is UTC.
  readonly homeZone?: string;
}

// Copies an installed store into a fresh temp folder and starts the standard distribution on it with
// a model that answers from the script, for tests that drive the assistant through the real start.
// The host stops and the folder goes when the test ends, or in the cleanups that addCleanup gets.
export async function startAssistantTestHost(
  replies: readonly ScriptedReply[] = [],
  options: AssistantTestHostOptions = {},
): Promise<AssistantTestHost> {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-assistant-'));
  const held: HeldHost = { nixie: null };
  const addCleanup = options.addCleanup ?? onTestFinished;

  // Cleanups run in the order they were registered, and the host needs its store and its folder to
  // stop. Each is made outside this function, because Bun keeps them, and a function written here
  // would keep the requests of the whole test.
  addCleanup(makeStopHost(held));
  addCleanup(makeRemoveFolder(folder));

  // Before the clock starts, so a slow install moves no time the test asked for.
  const isInMemory = options.isStoreInMemory === true || options.storeBytes !== undefined;
  const files = isInMemory ? null : await writeInstalledStore(folder);
  const scripted = buildScriptedProvider(replies);
  const usedModels: string[] = [];
  const startedAtMs = systemClock.now();
  const readNow = () => (options.isClockStill === true ? startedAtMs : systemClock.now());

  const moved = {
    durationMs: options.startAtMs === undefined ? 0 : options.startAtMs - startedAtMs,
  };

  // Each sleep in progress, which a move of the clock past its due time ends at once.
  const sleepers = new Set<{ readonly dueAtMs: number; readonly wake: AbortController }>();

  const clock: Clock = {
    now: () => readNow() + moved.durationMs,
    sleep: async (durationMs, signal) => {
      const sleeper = { dueAtMs: clock.now() + durationMs, wake: new AbortController() };

      sleepers.add(sleeper);

      const wakes = signal === undefined ? [sleeper.wake.signal] : [signal, sleeper.wake.signal];

      await systemClock.sleep(durationMs, AbortSignal.any(wakes));

      sleepers.delete(sleeper);
    },
  };

  const deps = {
    clock,
    ids: options.ids ?? systemIDs,
    log: throwHookFailure,
  };

  const model: NixieModelDeps = {
    ...buildScriptedModels(),
    harness: (profile) => ({
      stream: (request, signal) => {
        usedModels.push(profile.model);

        return scripted.provider.stream(request, signal);
      },
    }),
  };

  const planOptions = {
    homeZone: options.homeZone ?? 'UTC',
    ...(options.wakeAfterMs === undefined ? {} : { wakeAfterMs: options.wakeAfterMs }),
    ...(options.remindersMinGapMinutes === undefined
      ? {}
      : { remindersMinGapMinutes: options.remindersMinGapMinutes }),
  };

  const hostDeps = {
    ...deps,
    model,
    ...(options.codeRunner === undefined ? {} : { code: options.codeRunner }),
    ...(options.codingService === undefined ? {} : { codingService: options.codingService }),
    ...(options.scripts === undefined ? {} : { scripts: options.scripts }),
    ...(options.live === undefined ? {} : { live: options.live }),
  };

  const started =
    files === null
      ? await startInMemory(planOptions, hostDeps, options.storeBytes)
      : await startInlineNixie({ ...files, ...planOptions }, hostDeps);

  invariant(started.kind === 'started', `start refused: ${JSON.stringify(started)}`);

  held.nixie = started.nixie;

  return {
    nixie: started.nixie,
    scripted,
    usedModels,
    model,
    folder,
    clock,
    advanceClock: (durationMs) => {
      moved.durationMs += durationMs;

      for (const sleeper of sleepers) {
        if (sleeper.dueAtMs <= clock.now()) {
          sleeper.wake.abort();
        }
      }
    },
    replaceHost: (nixie) => {
      held.nixie = nixie;
    },
  };
}

function makeRemoveFolder(folder: string): () => void {
  return () => {
    rmSync(folder, { recursive: true, force: true });
  };
}

async function startInMemory(
  options: NixiePlanOptions,
  deps: NixieHostDeps,
  storeBytes: Uint8Array | undefined,
): Promise<OpenedHost> {
  const installed = await readInstalledStore();
  const store = await createTestStore([], { bytes: storeBytes ?? installed.data });

  return openNixieHost(
    store,
    {
      keyRing: openLocalKeyRing(installed.rootKey),
      rootKeyTexts: [],
      beforeUpgrade: null,
      endUpgrade: null,
    },
    options,
    deps,
  );
}
