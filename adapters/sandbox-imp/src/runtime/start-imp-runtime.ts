import type { RuntimeSpec, SandboxRuntime } from '@heynixie/sandbox';
import { requireSandboxSpec } from '@heynixie/sandbox';
import { BACKUP_OPT_OUT_REFUSAL, SANDBOX_ID_LABEL, START_CALL_LIMIT_MS } from '../constants.ts';
import { addPinnedImage } from '../sandbox/add-pinned-image.ts';
import { buildImpGuest } from '../sandbox/build-imp-guest.ts';
import { requireHeldImage } from '../sandbox/require-held-image.ts';
import { requirePinnedDigest } from '../sandbox/require-pinned-digest.ts';
import type { ImpPort, PinnedImage } from '../types.ts';
import { buildForwardRegistry } from './build-forward-registry.ts';
import { toImpName } from './to-imp-name.ts';

export interface ImpRuntimeOptions {
  // the calls to impd, as buildImpPort makes them
  readonly port: ImpPort;

  // The images that the sandboxes run, each under the name that a sandbox kind gives.
  readonly images: readonly PinnedImage[];

  // Ends the start, such as when nixie stops during it.
  readonly signal?: AbortSignal;
}

// impd's imps as a sandbox runtime. No imp has a network, so one with public access reaches only its
// forwards. impd ends each forward when it sleeps the imp, idle ones on its own, so every process in
// the guest opens them again first.
export async function startImpRuntime(options: ImpRuntimeOptions): Promise<SandboxRuntime> {
  for (const image of options.images) {
    requirePinnedDigest(image);
  }

  const features = await options.port.readFeatures(startLimit(START_CALL_LIMIT_MS, options.signal));

  // Without enforced egress, a guest that may hold the user's words reaches the network.
  if (!features.isEgressEnforced) {
    throw new Error(
      'impd does not report egress.isEnforced as true, so it cannot keep a sandbox off the network and nixie holds no sandbox. Run nixie on an impd that enforces egress.',
    );
  }

  // A sandbox's disk may hold the user's files, which must stay out of impd's backups.
  if (!features.hasBackupOptOut) {
    throw new Error(BACKUP_OPT_OUT_REFUSAL);
  }

  const registry = buildForwardRegistry(options.port);

  return {
    networks: ['none', 'public'],
    create: async (id, spec, answer, forwards = []) => {
      requireSandboxSpec(spec);
      refuseUnheld(spec, answer !== null);

      const name = toImpName(id);
      const image = options.images.find((pinned) => pinned.name === spec.image);

      // impd evicts an image that no imp uses, whoever added it.
      if (image !== undefined) {
        await addPinnedImage(options.port, image);
      }

      await options.port.createImp({
        name,
        image: spec.image,
        vcpus: spec.limits.vcpus,
        memoryMib: spec.limits.memoryMiB,
        diskMib: spec.limits.diskMiB,
        labels: { [SANDBOX_ID_LABEL]: id },
      });

      await registry.listen(name, { answer, forwards });

      return buildImpGuest({ port: options.port, forwards: registry, name });
    },
    open: async (id, spec, answer, forwards = []) => {
      refuseUnheld(spec, answer !== null);

      const name = toImpName(id);

      const state = await options.port.readImpState(name);

      if (state === null) {
        return null;
      }

      if (state !== 'running') {
        await options.port.wakeImp(name);
      }

      await registry.listen(name, { answer, forwards });

      return buildImpGuest({ port: options.port, forwards: registry, name });
    },
    sleep: async (id) => {
      const name = toImpName(id);

      await registry.hush(name);

      if ((await options.port.readImpState(name)) === 'running') {
        await options.port.sleepImp(name);
      }
    },
    destroy: async (id) => {
      const name = toImpName(id);

      await registry.hush(name);
      await options.port.removeImp(name);
    },
    ping: async (signal) => {
      await options.port.readFeatures(signal);
    },
    takeImage: async (name, signal) => {
      const image = options.images.find((pinned) => pinned.name === name);

      await (image === undefined
        ? requireHeldImage(options.port, name, signal)
        : addPinnedImage(options.port, image, signal));
    },
  };
}

function startLimit(limitMs: number, signal: AbortSignal | undefined): AbortSignal {
  const limit = AbortSignal.timeout(limitMs);

  return signal === undefined ? limit : AbortSignal.any([limit, signal]);
}

// The service refuses at start a kind that needs a network the runtime lacks, or public network
// with an answer, so only a caller that skipped it reaches a throw here.
function refuseUnheld(spec: RuntimeSpec, hasAnswer: boolean): void {
  if (typeof spec.network === 'object') {
    throw new TypeError('impd holds no imp to the network access hosts');
  }

  if (spec.network === 'public' && hasAnswer) {
    throw new Error('a sandbox with public network gets no answer from the host');
  }
}
