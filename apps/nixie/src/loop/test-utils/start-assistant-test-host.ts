import { onTestFinished } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Clock } from '@heynixie/kernel';
import { buildScriptedProvider } from '@heynixie/model-loop/test-utils';
import type { ScriptedProvider, ScriptedReply } from '@heynixie/model-loop/test-utils';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import type { NixieCodeRunner } from '../../code/build-code-feature.ts';
import type { NixieModelDeps } from '../../start/build-nixie-features.ts';
import { installNixieHost } from '../../start/install-nixie-host.ts';
import type { NixieHost } from '../../start/open-nixie-host.ts';
import { startNixieHost } from '../../start/start-nixie-host.ts';
import { systemIDs } from '../../start/system-ids.ts';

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
}

// Installs the standard distribution in a fresh temp folder and starts it with a model that answers
// from the script, for tests that drive the assistant through the real start. The host stops and the
// folder goes when the test ends.
export async function startAssistantTestHost(
  replies: readonly ScriptedReply[] = [],
  options: AssistantTestHostOptions = {},
): Promise<AssistantTestHost> {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-assistant-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const rootKeyPath = join(folder, 'root.key');

  writeFileSync(rootKeyPath, crypto.getRandomValues(new Uint8Array(32)));

  const config = { dataPath: join(folder, 'nixie.db'), rootKeyPath, zone: 'UTC' };
  const scripted = buildScriptedProvider(replies);
  const usedModels: string[] = [];
  const moved = { durationMs: 0 };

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
    ids: systemIDs,
    onCommitHookError: (error: unknown) => {
      throw error;
    },
  };

  const installed = await installNixieHost(config, deps);

  invariant(installed.kind === 'installed', `install refused: ${JSON.stringify(installed)}`);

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
    makeProvider: (profile) => ({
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
  onTestFinished(() => started.nixie.stop());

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
