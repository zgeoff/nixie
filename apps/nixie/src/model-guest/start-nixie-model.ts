import type { ProviderProfile, SendRequest } from '@heynixie/model-provider';
import { sandboxModelProvider } from '@heynixie/model-provider';
import type { SandboxAdapter } from '@heynixie/sandbox';
import type { Clock } from '@zgeoff/std';
import { buildDeploymentModel } from '../start/build-deployment-model.ts';
import type { NixieModelDeps } from '../start/build-nixie-features.ts';
import { serveModelBroker } from './serve-model-broker.ts';
import type { ModelSandboxFailure } from './start-model-sandboxes.ts';
import { startModelSandboxes } from './start-model-sandboxes.ts';
import { toGuestProfile } from './to-guest-profile.ts';

export interface NixieModelPlan {
  // The deployment's binding: the profile that runs until the owner chooses another, and whose
  // route every stored profile shares.
  readonly profile: ProviderProfile;
  readonly contextWindow: number;

  // Reads the provider's key at each request, so a rotated key file takes effect without a restart.
  readonly readSecret: () => Promise<string>;

  // Sends the broker's request to the provider.
  readonly send: SendRequest;

  // The host socket the broker listens on, which the sandboxes' tool route reaches.
  readonly socketPath: string;
  readonly sandboxes: SandboxAdapter;

  // The sandbox image the guests run in, with Bun on its PATH.
  readonly image: string;

  // The bundled guest entry of the provider package.
  readonly guestScript: Uint8Array<ArrayBuffer>;
  readonly clock: Clock;
  readonly onFailure: (failure: ModelSandboxFailure) => void;
}

export interface NixieModelRunning {
  readonly model: NixieModelDeps;
  readonly stop: () => Promise<void>;
}

// A sandbox stays up this long after its thread's last request, so a conversation's next turn
// reuses it.
const IDLE_MS = 10 * 60_000;

// The model the standard distribution runs: each request goes to a fresh guest in its thread's
// sandbox, on whichever profile its role has, and only the host broker adds the provider's key, on
// its way to the binding's origin.
export async function startNixieModel(plan: NixieModelPlan): Promise<NixieModelRunning> {
  const broker = await serveModelBroker({
    profile: plan.profile,
    readSecret: plan.readSecret,
    send: plan.send,
    socketPath: plan.socketPath,
  });

  try {
    const sandboxes = startModelSandboxes({
      sandboxes: plan.sandboxes,
      image: plan.image,
      guestScript: plan.guestScript,
      clock: plan.clock,
      idleMs: IDLE_MS,
      onFailure: plan.onFailure,
    });

    return {
      model: {
        ...buildDeploymentModel({ profile: plan.profile, contextWindow: plan.contextWindow }),
        makeProvider: (profile) => {
          const guestProfile = toGuestProfile(profile);

          return {
            stream: (request, signal) =>
              sandboxModelProvider({
                profile: guestProfile,
                clock: plan.clock,
                startGuest: () => sandboxes.startGuest(request.cacheKey),
              }).stream(request, signal),
          };
        },
      },
      stop: async () => {
        try {
          await sandboxes.stop();
        } finally {
          await broker.stop();
        }
      },
    };
  } catch (error) {
    await broker.stop();

    throw error;
  }
}
