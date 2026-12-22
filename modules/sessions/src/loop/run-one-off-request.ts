import { systemClock } from '@heynixie/clock';
import type { Logger } from '@heynixie/logger';
import type { Harness, ResolvedProfile } from '@heynixie/models';
import { bindHarness, grantModelSecret } from '@heynixie/models';
import { buildSandboxSpec, removeSandboxes, sandboxSizes } from '@heynixie/sandbox';
import type { Sandbox } from '@heynixie/sandbox';
import type { LoopHostFrame } from '@heynixie/wire/loop';
import { ignoreRejection } from '@zgeoff/std';
import { buildGuestCommand } from '../task/build-guest-command';
import { getHarnessImage } from '../task/get-harness-image';
import type { SystemTaskOptions } from '../task/make-system-task-runner';
import { resolvePlanTurnProfile } from '../turn/resolve-plan-turn-profile';
import type { TurnStop } from '../types';
import { buildRoutedModel } from '../utils/build-routed-model';
import { buildBoundedGuest } from './build-bounded-guest';
import { resolveBeforeAbort } from './resolve-before-abort';
import { runLoopRequest } from './run-loop-request';
import type { RequestEnd } from './run-loop-request';
import type { StartLoopGuest } from './types';

export interface OneOffOptions extends Pick<
  SystemTaskOptions,
  'credentials' | 'sandboxes' | 'images'
> {
  readonly log: Logger;
  readonly startGuest: StartLoopGuest;
  readonly spend:
    | (Pick<TurnStop, 'planLogins'> & {
        readonly checkTurns: () => Promise<'open' | 'stopped'>;
      })
    | null;
}

export interface OneOffRequest {
  readonly profile: ResolvedProfile;
  readonly system: string;
  readonly prompt: string;
  readonly signal: AbortSignal;
  readonly maxTokens: number;
}

// A fresh sandbox gives the gateway a separate count. Nothing opens a session, writes a
// transcript or registers a tool endpoint, and no later request reuses this guest or its disk.
export async function runOneOffRequest(
  options: OneOffOptions,
  input: OneOffRequest,
): Promise<RequestEnd | null> {
  const profile = input.profile;
  const signal = input.signal;

  signal.throwIfAborted();

  if (options.spend !== null && (await options.spend.checkTurns()) === 'stopped') {
    return null;
  }

  signal.throwIfAborted();

  const harness = bindHarness(profile.profile);

  const turnProfile = resolvePlanTurnProfile({
    profile: profile.profile,
    turnProfile: harness.toTurnProfile('one-off'),
    spend: options.spend ?? undefined,
  });

  const remove = (sandbox: Sandbox) => {
    ignoreRejection(
      removeSandboxes([sandbox], options.log),
      'each failed destroy is logged as sandbox.remove_failed',
    );
  };

  const created = await resolveBeforeAbort(createSandbox(options, input, harness), signal, remove);

  if (created.kind === 'aborted') {
    return null;
  }

  const sandbox = created.value;

  try {
    const routed = buildRoutedModel({
      profile,
      turnProfile,
      isRouted: options.spend !== null,
      sandboxName: sandbox.id,
    });

    // Request numbers are local to a channel. Zero has no corresponding log sequence.
    const frame: Extract<LoopHostFrame, { type: 'request' }> = {
      type: 'request',
      request: 0,
      profile: { ...routed.turnProfile, maxTokens: input.maxTokens },
      input: {
        cacheKey: crypto.randomUUID(),
        system: input.system,
        messages: [{ role: 'user', content: [{ type: 'text', text: input.prompt }] }],
        tools: [],
      },
    };

    const command = buildGuestCommand(options.sandboxes, harness.guest);

    const started = await resolveBeforeAbort(
      options.startGuest(sandbox, command),
      signal,
      (late) => {
        ignoreRejection(late.stop(), 'the sandbox that holds the guest is removed next');
      },
    );

    if (started.kind === 'aborted') {
      return null;
    }

    const guest = buildBoundedGuest(started.value, {
      clock: systemClock,
      log: options.log,

      // The sandbox always retires, even when the guest fails to stop.
      onAbandoned: () => {},
    });

    try {
      return await runLoopRequest(guest, frame, {
        interrupt: signal,
        stop: signal,
        afterSend: () => Promise.resolve(),
        log: options.log,
      });
    } finally {
      await guest.stop();
    }
  } finally {
    remove(sandbox);
  }
}

async function createSandbox(
  options: OneOffOptions,
  input: OneOffRequest,
  harness: Harness,
): Promise<Sandbox> {
  const secret = await grantModelSecret(input.profile, harness, {
    store: options.credentials.store,
    sandboxes: options.sandboxes,
  });

  input.signal.throwIfAborted();

  return options.sandboxes.create(
    buildSandboxSpec({
      kind: 'activity',
      owner: 'activity',
      image: getHarnessImage(options.images, harness.imageKey),
      modelGrant: harness.buildGrant(secret),
      limits: sandboxSizes.loop,
    }),
  );
}
