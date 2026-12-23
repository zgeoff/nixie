import { onTestFinished } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import type { ScriptedProvider, ScriptedReply } from '@heynixie/agent/test-utils';
import { openLocalKeyRing } from '@heynixie/events';
import type { Clock, IDSource } from '@heynixie/kernel';
import { createTestStore } from '@heynixie/storage/test-utils';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import type { NixieCodeRunner } from '../../code/build-code-feature.ts';
import { makeStarterRules } from '../../rules/make-starter-rules.ts';
import type { NixieModelDeps } from '../../start/build-nixie-features.ts';
import { createNixieInstallation } from '../../start/install-nixie-host.ts';
import { openNixieHost } from '../../start/open-nixie-host.ts';
import type {
  NixieHost,
  NixieHostDeps,
  NixiePlanOptions,
  OpenedHost,
} from '../../start/open-nixie-host.ts';
import { startNixieHost } from '../../start/start-nixie-host.ts';
import { systemIDs } from '../../start/system-ids.ts';
import { writeInstalledStore } from '../../test-utils/write-installed-store.ts';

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
}

export interface AssistantTestHostOptions {
  // How long the conversation idles before the clock wakes it. Left out, the clock stays off.
  readonly wakeAfterMs?: number;

  // Where the model's code runs. Left out, every code run refuses.
  readonly codeRunner?: NixieCodeRunner;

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

  // The IANA zone the host reads local times in. Left out, it is UTC.
  readonly zone?: string;
}

// Copies an installed store into a fresh temp folder and starts the standard distribution on it with
// a model that answers from the script, for tests that drive the assistant through the real start.
// The host stops and the folder goes when the test ends.
export async function startAssistantTestHost(
  replies: readonly ScriptedReply[] = [],
  options: AssistantTestHostOptions = {},
): Promise<AssistantTestHost> {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-assistant-'));
  const held: { nixie: NixieHost | null } = { nixie: null };

  // Cleanups run in the order they were registered, and the host needs its store and its folder to
  // stop.
  onTestFinished(async () => {
    await held.nixie?.stop({ graceMs: 0 });
  });

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  // Before the clock starts, so a slow install moves no time the test asked for.
  const files = options.isStoreInMemory === true ? null : await writeInstalledStore(folder);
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
    bootstrap: {
      profile: {
        api: 'anthropic-messages',
        model: 'orchard-large',
        baseURL: 'https://models.orchard.test/v1',
        credential: { kind: 'api_key' },
        effort: 'medium',
        cacheLifetime: 'short',
      },
      contextWindow: 200_000,
    },
    send: () => Promise.reject(new Error('the scripted model sends nothing')),
    harness: (profile) => ({
      stream: (request, signal) => {
        usedModels.push(profile.model);

        return scripted.provider.stream(request, signal);
      },
    }),
  };

  const planOptions = {
    zone: options.zone ?? 'UTC',
    ...(options.wakeAfterMs === undefined ? {} : { wakeAfterMs: options.wakeAfterMs }),
  };

  const hostDeps = {
    ...deps,
    model,
    ...(options.codeRunner === undefined ? {} : { code: options.codeRunner }),
  };

  const started =
    files === null
      ? await startInMemory(planOptions, hostDeps)
      : await startNixieHost({ ...files, ...planOptions }, hostDeps);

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
  };
}

async function startInMemory(options: NixiePlanOptions, deps: NixieHostDeps): Promise<OpenedHost> {
  const store = await createTestStore([]);

  const keyRing = openLocalKeyRing(crypto.getRandomValues(new Uint8Array(32)));

  // The installation closes the store it fills, and the host still needs this one.
  const installed = await createNixieInstallation(
    { ...store, close: () => Promise.resolve() },
    keyRing,
    { ...options, ...deps },
    (readActors) => [makeStarterRules(readActors)],
  );

  invariant(installed.kind === 'created', `install refused: ${JSON.stringify(installed)}`);

  return openNixieHost(store, { keyRing }, options, deps);
}
