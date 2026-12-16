import { onTestFinished } from 'bun:test';
import { join } from 'node:path';
import type { ContractClient } from '@heynixie/contract';
import type { ProviderProfile } from '@heynixie/model-provider';
import type { ScriptedFetch } from '@heynixie/model-provider/test-utils';
import { TEST_IMAGE, setupTestSandboxes } from '@heynixie/sandbox/test-utils';
import { readOptionalText, systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import type { ModelSandboxFailure } from '../model-guest/start-model-sandboxes.ts';
import { startNixieModel } from '../model-guest/start-nixie-model.ts';
import { writeReleaseBundle } from '../release/write-release-bundle.ts';
import { parseRuleFiles } from '../rules/parse-rule-files.ts';
import { startNixie } from '../start-nixie.ts';
import type { NixieRunning } from '../start-nixie.ts';
import { signInServed } from './sign-in-served.ts';

export interface JourneyHostPlan {
  // The test's temp folder: the release bundle and the broker's socket go here.
  readonly folder: string;
  readonly dataPath: string;
  readonly rootKeyPath: string;

  // The owner's rules file, as nixie start reads it from NIXIE_RULES_DIR.
  readonly rulesText: string;

  // The provider's API, which only the host broker reaches.
  readonly api: ScriptedFetch;

  // 0 picks a free port; a restart passes the port it had, so an enrolled device reaches it again.
  readonly port: number;

  // The owner's definitions folder, as NIXIE_DEFINITIONS_DIR names it.
  readonly definitionsDir?: string;
}

export interface JourneyHost {
  readonly running: NixieRunning;

  // The owner's device, enrolled with a code over the served API.
  readonly served: ContractClient;
  readonly stop: () => Promise<void>;
}

const PROFILE: ProviderProfile = {
  api: 'anthropic-messages',
  model: 'claude-haiku-5-5',
  baseURL: 'https://models.example.test/anthropic',
  credential: { kind: 'api_key' },
  effort: 'medium',
  cacheLifetime: 'short',
};

// The standard distribution on an installed or imported store, served on loopback, with the model
// on its shipped path: the release bundle's guest in a Docker sandbox per thread, behind the host
// broker. Only the provider's API is scripted. A failed sandbox fails the test.
export async function startJourneyHost(plan: JourneyHostPlan): Promise<JourneyHost> {
  const rules = parseRuleFiles(new Map([['rules/owner.yaml', plan.rulesText]]));

  invariant(rules.kind === 'parsed', 'the owner rules did not parse');

  const guestScript = await readGuestScript(join(plan.folder, 'bundle'));

  const socketPath = join(plan.folder, 'broker.sock');

  const sandboxes = await setupTestSandboxes(() => ({ path: socketPath }));

  const failures: ModelSandboxFailure[] = [];

  onTestFinished(() => {
    invariant(failures.length === 0, `a model sandbox failed: ${JSON.stringify(failures)}`);
  });

  const model = await startNixieModel({
    profile: PROFILE,
    readSecret: () => Promise.resolve('orchard-secret-key'),
    send: plan.api.send,
    socketPath,
    sandboxes: sandboxes.adapter,
    image: TEST_IMAGE,
    guestScript,
    clock: systemClock,
    contextWindow: 200_000,
    onFailure: (failure) => {
      failures.push(failure);
    },
  });

  const started = await startNixie(
    {
      dataPath: plan.dataPath,
      rootKeyPath: plan.rootKeyPath,
      rules: rules.rules,
      serve: { port: plan.port },
      ...(plan.definitionsDir === undefined ? {} : { definitionsDir: plan.definitionsDir }),
    },
    { model: model.model },
  );

  if (started.kind === 'failed') {
    await model.stop();

    throw new Error(`the journey host did not start: ${started.error}`);
  }

  const state = { isStopped: false };

  const stop = async () => {
    if (state.isStopped) {
      return;
    }

    state.isStopped = true;

    await started.stop();
    await model.stop();
  };

  onTestFinished(stop);

  const served = await signInServed(started);

  return { running: started, served, stop };
}

// Builds the release bundle once per folder, as the image build does, and reads its guest.
async function readGuestScript(bundleDir: string): Promise<Uint8Array<ArrayBuffer>> {
  const guestPath = join(bundleDir, 'model-guest.js');

  const existing = await readOptionalText(guestPath);

  if (existing === undefined) {
    await writeReleaseBundle(bundleDir);
  }

  const bytes = await Bun.file(guestPath).arrayBuffer();

  return new Uint8Array(bytes);
}
