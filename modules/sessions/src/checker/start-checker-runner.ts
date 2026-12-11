import type { Clock } from '@heynixie/clock';
import type { CredentialStore } from '@heynixie/credentials';
import type { Logger } from '@heynixie/logger';
import {
  bindHarness,
  grantModelSecret,
  probeStoredKeyMissing,
  readStoredFingerprint,
} from '@heynixie/models';
import type { Harness, ModelMeter, PlanLoginsHolder, ResolvedProfile } from '@heynixie/models';
import type {
  GuestCommand,
  Sandbox,
  SandboxAdapter,
  SandboxLimits,
  SandboxSpec,
} from '@heynixie/sandbox';
import { buildSandboxSpec, findKeptSandbox, removeSandboxes } from '@heynixie/sandbox';
import type { TurnProfile } from '@heynixie/wire/guest';
import invariant from 'tiny-invariant';
import type { StartLoopGuest } from '../loop/types';
import { runSandboxCheck } from '../sandbox/run-sandbox-check';
import { PlanLoginError } from '../turn/plan-login-error';
import { resolvePlanTurnProfile } from '../turn/resolve-plan-turn-profile';
import { buildRoutedModel } from '../utils/build-routed-model';
import type { AbandonedSandboxes } from '../utils/create-abandoned-sandboxes';
import { createAbandonedSandboxes } from '../utils/create-abandoned-sandboxes';
import type { KeyedHold } from '../utils/create-keyed-hold';
import { createKeyedHold } from '../utils/create-keyed-hold';
import { checkerOutputFormat } from './checker-output-format';
import type { CheckerRequest, RunCheck } from './checker-request';
import { makeChecker } from './make-checker';
import { runLoopCheck } from './run-loop-check';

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

  // the gateway's plan logins, which a check on a plan profile reads; set with spendStop
  readonly planLogins?: PlanLoginsHolder;

  // starts the guest of each check on a harness whose record has roles
  readonly startGuest?: StartLoopGuest;

  readonly log: Logger;
}

export async function startCheckerRunner(options: CheckerRunnerOptions): Promise<RunCheck> {
  const harness = bindHarness(options.profile.profile);
  const abandoned = createAbandonedSandboxes(options.log);

  // The checker holds the sandbox that the model key's grant made, so a replaced stored key makes a
  // new one. A stored key that no one has added yet waits for the first check.
  const hold = createKeyedHold(
    () => readStoredFingerprint(options.store, options.profile),
    () => createCheckerRun(options, harness, abandoned),
  );

  if (!(await probeStoredKeyMissing(options.store, options.profile))) {
    await hold.read();
  }

  const ask =
    harness.roles === null
      ? makeSandboxAsk(options, hold)
      : makeLoopAsk(options, hold, harness, abandoned);

  return makeChecker({
    model: options.profile.profile.model,
    clock: options.clock,
    ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
    ask,
  });
}

export const checkerOwner = 'checker';

interface CheckerRun {
  readonly sandbox: Sandbox;
  readonly turnProfile: TurnProfile;
}

async function createCheckerRun(
  options: CheckerRunnerOptions,
  harness: Harness,
  abandoned: AbandonedSandboxes,
): Promise<CheckerRun> {
  const secret = await grantModelSecret(options.profile, harness, options);

  const spec = buildSandboxSpec({
    kind: 'checker',
    image: options.image,
    owner: checkerOwner,
    limits: options.limits,
    modelGrant: harness.buildGrant(secret),
  });

  const sandbox = await createCheckerSandbox(options.sandboxes, spec, abandoned, options.log);

  const routed = buildRoutedModel({
    isRouted: options.gateway !== undefined,
    profile: options.profile,
    turnProfile: harness.toTurnProfile('one-off'),
    sandboxName: sandbox.id,
  });

  return { sandbox, turnProfile: routed.turnProfile };
}

// An abandoned sandbox can still list until its removal ends, so the checker neither keeps it nor
// removes it again.
async function createCheckerSandbox(
  sandboxes: SandboxAdapter,
  spec: SandboxSpec,
  abandoned: AbandonedSandboxes,
  log: Logger,
): Promise<Sandbox> {
  const listed = await sandboxes.list(checkerOwner);

  const existing = listed.filter((sandbox) => !abandoned.isAbandoned(sandbox.id));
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

type CheckerAsk = (request: CheckerRequest, signal: AbortSignal) => Promise<unknown>;

// On a harness with no roles, the runner sends the check to the guest's check entry, which answers
// it whole.
function makeSandboxAsk(options: CheckerRunnerOptions, hold: KeyedHold<CheckerRun>): CheckerAsk {
  return async (request, signal) => {
    const run = await hold.read();

    // a harness with no roles runs a check only on the Agent SDK, as the models config allows
    invariant(
      run.turnProfile.harness === 'agent-sdk',
      `the ${run.turnProfile.harness} harness runs no check`,
    );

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
  };
}

// On a harness with roles, each check starts a guest of its own in the held sandbox and sends it one
// request frame. A guest whose stop has no confirmed exit retires the sandbox, so the next check
// makes a new one.
function makeLoopAsk(
  options: CheckerRunnerOptions,
  hold: KeyedHold<CheckerRun>,
  harness: Harness,
  abandoned: AbandonedSandboxes,
): CheckerAsk {
  const startGuest = options.startGuest;

  invariant(startGuest, `the ${harness.id} harness runs each check in a guest it starts`);

  const counter = { request: 0 };

  const dropped = new Set<string>();

  return async (request, signal) => {
    const run = await readLiveRun(hold, abandoned, dropped);

    counter.request += 1;

    const turnProfile = resolveCheckTurnProfile(options, run, counter.request);

    invariant(
      turnProfile.harness === 'loop',
      `a check on a loop guest got a ${turnProfile.harness} profile`,
    );

    return runLoopCheck({
      sandbox: run.sandbox,
      command: options.command,
      startGuest,
      frame: {
        type: 'request',
        request: counter.request,
        profile: turnProfile,
        input: {
          cacheKey: checkerOwner,
          system: request.prompt,
          tools: [],
          messages: [{ role: 'user', content: [{ type: 'text', text: request.input }] }],
        },
        output: checkerOutputFormat,
      },
      prices: options.profile.profile.prices,
      clock: options.clock,
      onAbandoned: () => {
        abandoned.remove(run.sandbox);
      },
      signal,
      log: options.log,
    });
  };
}

// The held run, or a new one when a guest's stop retired the held run's sandbox. Checks at once
// that find the same retired sandbox let go of it once, so they share the one new run.
async function readLiveRun(
  hold: KeyedHold<CheckerRun>,
  abandoned: AbandonedSandboxes,
  dropped: Set<string>,
): Promise<CheckerRun> {
  const run = await hold.read();

  if (!abandoned.isAbandoned(run.sandbox.id)) {
    return run;
  }

  if (!dropped.has(run.sandbox.id)) {
    dropped.add(run.sandbox.id);
    hold.drop();
  }

  return hold.read();
}

// The check's turn profile, with the account and the plan of the gateway's login on a plan profile.
// The checker gives "unsure" for a check that throws, so a login it cannot use is logged here.
function resolveCheckTurnProfile(
  options: CheckerRunnerOptions,
  run: CheckerRun,
  request: number,
): TurnProfile {
  try {
    return resolvePlanTurnProfile({
      turnProfile: run.turnProfile,
      profile: options.profile.profile,
      spend: options.planLogins === undefined ? undefined : { planLogins: options.planLogins },
    });
  } catch (error) {
    if (error instanceof PlanLoginError) {
      options.log(
        'checker.plan_login_failed',
        { request, profile: options.profile.profile.id, problem: error.problem },
        'warn',
      );
    }

    throw error;
  }
}
