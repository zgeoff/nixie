import type { RuntimeSpec, SandboxRuntime } from '@heynixie/sandbox';
import { GUEST_TOOL_PORT, requireSandboxSpec } from '@heynixie/sandbox';
import { P, match } from 'ts-pattern';
import { BACKUP_OPT_OUT_REFUSAL, SANDBOX_ID_LABEL, START_CALL_LIMIT_MS } from '../constants.ts';
import { addPinnedImage } from '../sandbox/add-pinned-image.ts';
import { buildImpGuest } from '../sandbox/build-imp-guest.ts';
import { requireHeldImage } from '../sandbox/require-held-image.ts';
import { requirePinnedDigest } from '../sandbox/require-pinned-digest.ts';
import type { ImpPolicyMode, ImpPort, PinnedImage } from '../types.ts';
import { buildAnswerRegistry } from './build-answer-registry.ts';
import { pickNetworks } from './pick-networks.ts';
import { toImpName } from './to-imp-name.ts';

export interface ImpRuntimeOptions {
  // the calls to impd, as buildImpPort makes them
  readonly port: ImpPort;

  // The images that the sandboxes run, each under the name that a sandbox kind gives.
  readonly images: readonly PinnedImage[];

  // Ends the start, such as when nixie stops during it.
  readonly signal?: AbortSignal;
}

// impd's imps as a sandbox runtime. An answer reaches the guest through a reverse forward to a
// server on this host's loopback. impd ends the forward whenever it sleeps the imp, idle ones on
// its own, so each process in the guest opens it again first.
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

  const networks = pickNetworks(features);
  const answers = buildAnswerRegistry(options.port, GUEST_TOOL_PORT);

  return {
    networks,
    create: async (id, spec, answer) => {
      requireSandboxSpec(spec);

      const policy = pickImpPolicy(spec, answer !== null, networks);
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
        policy,
      });

      if (answer !== null) {
        await answers.listen(name, answer);
      }

      return buildImpGuest({ port: options.port, answers, name });
    },
    open: async (id, spec, answer) => {
      pickImpPolicy(spec, answer !== null, networks);

      const name = toImpName(id);

      const state = await options.port.readImpState(name);

      if (state === null) {
        return null;
      }

      if (state !== 'running') {
        await options.port.wakeImp(name);
      }

      if (answer !== null) {
        await answers.listen(name, answer);
      }

      return buildImpGuest({ port: options.port, answers, name });
    },
    sleep: async (id) => {
      const name = toImpName(id);

      await answers.hush(name);

      if ((await options.port.readImpState(name)) === 'running') {
        await options.port.sleepImp(name);
      }
    },
    destroy: async (id) => {
      const name = toImpName(id);

      await answers.hush(name);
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
function pickImpPolicy(
  spec: RuntimeSpec,
  hasAnswer: boolean,
  networks: SandboxRuntime['networks'],
): ImpPolicyMode {
  const mode = match(spec.network)
    .with('none', 'public', (network) => network)
    .with({ hosts: P._ }, () => 'hosts' as const)
    .exhaustive();

  if (mode === 'hosts' || !networks.includes(mode)) {
    throw new Error(`impd holds no imp to the network access ${mode}`);
  }

  if (mode === 'public' && hasAnswer) {
    throw new Error('a sandbox with public network gets no answer from the host');
  }

  return mode;
}
