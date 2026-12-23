import { onTestFinished } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import type { ScriptedProvider, ScriptedReply } from '@heynixie/agent/test-utils';
import type { Clock, IDSource } from '@heynixie/kernel';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import type { NixieCodeRunner } from '../../code/build-code-feature.ts';
import type { NixieModelDeps } from '../../start/build-nixie-features.ts';
import type { NixieHost } from '../../start/open-nixie-host.ts';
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

  // The test's own folder, which holds the store and the root key.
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

  // Where the host draws its IDs. Left out, they are random.
  readonly ids?: IDSource;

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

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const store = await writeInstalledStore(folder);

  const config = { ...store, zone: options.zone ?? 'UTC' };
  const scripted = buildScriptedProvider(replies);
  const usedModels: string[] = [];

  const moved = {
    durationMs: options.startAtMs === undefined ? 0 : options.startAtMs - systemClock.now(),
  };

  // Each sleep in progress, which a move of the clock past its due time ends at once.
  const sleepers = new Set<{ readonly dueAtMs: number; readonly wake: AbortController }>();

  const clock: Clock = {
    now: () => systemClock.now() + moved.durationMs,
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
    send: fetch,
    harness: (profile) => ({
      stream: (request, signal) => {
        usedModels.push(profile.model);

        return scripted.provider.stream(request, signal);
      },
    }),
  };

  const started = await startNixieHost(
    {
      ...config,
      ...(options.wakeAfterMs === undefined ? {} : { wakeAfterMs: options.wakeAfterMs }),
    },
    {
      ...deps,
      model,
      ...(options.codeRunner === undefined ? {} : { code: options.codeRunner }),
    },
  );

  invariant(started.kind === 'started', `start refused: ${JSON.stringify(started)}`);
  onTestFinished(() => started.nixie.stop({ graceMs: 0 }));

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
