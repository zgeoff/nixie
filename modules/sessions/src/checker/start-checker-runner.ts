import type { Clock } from '@heynixie/clock';
import type { CredentialStore } from '@heynixie/credentials';
import type { Logger } from '@heynixie/logger';
import {
  bindHarness,
  grantModelSecret,
  probeStoredKeyMissing,
  readStoredFingerprint,
} from '@heynixie/models';
import type { Harness, ModelMeter, ResolvedProfile } from '@heynixie/models';
import type {
  GuestCommand,
  Sandbox,
  SandboxAdapter,
  SandboxLimits,
  SandboxSpec,
} from '@heynixie/sandbox';
import { buildSandboxSpec, findKeptSandbox, removeSandboxes } from '@heynixie/sandbox';
import type { AgentSDKTurnProfile } from '@heynixie/wire/guest';
import invariant from 'tiny-invariant';
import { runSandboxCheck } from '../sandbox/run-sandbox-check';
import { buildRoutedModel } from '../utils/build-routed-model';
import { createKeyedHold } from '../utils/create-keyed-hold';
import type { RunCheck } from './checker-request';
import { makeChecker } from './make-checker';

export interface CheckerRunnerOptions {
  readonly profile: ResolvedProfile;
  readonly store: CredentialStore;
  readonly sandboxes: SandboxAdapter;
  readonly image: string;
  readonly limits: SandboxLimits;
  readonly command: GuestCommand;
  readonly timeoutMs?: number;

  readonly clock: Clock;

  // set when every model request goes through the gateway, which counts it under its sandbox
  readonly gateway?: ModelMeter;

  readonly log: Logger;
}

export async function startCheckerRunner(options: CheckerRunnerOptions): Promise<RunCheck> {
  const harness = bindHarness(options.profile.profile);

  // The checker holds the sandbox that the model key's grant made, so a replaced stored key makes a
  // new one. A stored key that no one has added yet waits for the first check.
  const hold = createKeyedHold(
    () => readStoredFingerprint(options.store, options.profile),
    () => createCheckerRun(options, harness),
  );

  if (!(await probeStoredKeyMissing(options.store, options.profile))) {
    await hold.read();
  }

  return makeChecker({
    model: options.profile.profile.model,
    clock: options.clock,
    ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
    ask: async (request, signal) => {
      const run = await hold.read();

      return runSandboxCheck({
        sandbox: run.sandbox,
        command: options.command,
        signal,
        log: options.log,
        request: {
          profile: run.turnProfile,
          systemPrompt: request.prompt,
          input: request.input,
        },
      });
    },
  });
}

export const checkerOwner = 'checker';

interface CheckerRun {
  readonly sandbox: Sandbox;
  readonly turnProfile: AgentSDKTurnProfile;
}

async function createCheckerRun(
  options: CheckerRunnerOptions,
  harness: Harness,
): Promise<CheckerRun> {
  const secret = await grantModelSecret(options.profile, harness, options);

  const spec = buildSandboxSpec({
    kind: 'checker',
    image: options.image,
    owner: checkerOwner,
    limits: options.limits,
    modelGrant: harness.buildGrant(secret),
  });

  const sandbox = await createCheckerSandbox(options.sandboxes, spec, options.log);

  const routed = buildRoutedModel({
    isRouted: options.gateway !== undefined,
    profile: options.profile,
    turnProfile: harness.toTurnProfile('one-off'),
    sandboxName: sandbox.id,
  });

  const turnProfile = routed.turnProfile;

  // the models config refuses the checker role on any harness but the Agent SDK, so no checker runs
  // on a plan profile
  invariant(turnProfile.harness === 'agent-sdk', `the ${harness.id} harness runs no check`);

  return { sandbox, turnProfile };
}

async function createCheckerSandbox(
  sandboxes: SandboxAdapter,
  spec: SandboxSpec,
  log: Logger,
): Promise<Sandbox> {
  const existing = await sandboxes.list(checkerOwner);

  const kept = findKeptSandbox(existing, spec);

  await removeSandboxes(
    existing.filter((sandbox) => sandbox !== kept),
    log,
  );

  if (kept !== undefined) {
    return kept;
  }

  return sandboxes.create(spec);
}
