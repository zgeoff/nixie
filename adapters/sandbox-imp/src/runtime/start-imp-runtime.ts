import type { Guest, RuntimeSpec, SandboxRuntime, SandboxSpec } from '@heynixie/sandbox';
import { GUEST_TOOL_PORT, STOP_GRACE_MS, requireSandboxSpec } from '@heynixie/sandbox';
import { P, match } from 'ts-pattern';
import { BACKUP_OPT_OUT_REFUSAL, SANDBOX_ID_LABEL } from '../constants.ts';
import type { RouteRegistry } from '../routing/build-route-registry.ts';
import { addPinnedImage } from '../sandbox/add-pinned-image.ts';
import type { PinnedImage } from '../sandbox/add-pinned-image.ts';
import { buildImpSandbox } from '../sandbox/build-imp-sandbox.ts';
import type { ImpPolicyMode, ImpPort } from '../types.ts';
import { buildAnswerRegistry } from './build-answer-registry.ts';
import { pickNetworks } from './pick-networks.ts';
import { toImpName } from './to-imp-name.ts';

export interface ImpRuntimeOptions {
  // the calls to impd, as buildImpPort makes them
  readonly port: ImpPort;

  // The images that the sandboxes run, each under the name that a sandbox kind gives.
  readonly images: readonly PinnedImage[];
}

// impd's imps as a sandbox runtime. An answer reaches the guest through a reverse forward to a
// server on this host's loopback. impd ends the forward whenever it sleeps the imp, idle ones on
// its own, so each process in the guest opens it again first.
export async function startImpRuntime(options: ImpRuntimeOptions): Promise<SandboxRuntime> {
  const features = await options.port.readFeatures();

  // A sandbox's disk may hold the user's files, which must stay out of impd's backups.
  if (!features.hasBackupOptOut) {
    throw new Error(BACKUP_OPT_OUT_REFUSAL);
  }

  for (const image of options.images) {
    await addPinnedImage(options.port, image);
  }

  const networks = pickNetworks(features);
  const answers = buildAnswerRegistry(options.port, GUEST_TOOL_PORT);

  const routes: RouteRegistry = {
    open: (name) => answers.reopen(name),
    close: (name) => answers.hush(name),
  };

  return {
    networks,
    create: async (id, spec, answer) => {
      const full = toSandboxSpec(spec);

      requireSandboxSpec(full);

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

      return buildGuest(options.port, routes, name, full);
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

      return buildGuest(options.port, routes, name, toSandboxSpec(spec));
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
  };
}

function toSandboxSpec(spec: RuntimeSpec): SandboxSpec {
  return { image: spec.image, limits: spec.limits, owner: 'sandboxes', toolRoute: false };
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

// A guest has no say over its sandbox's life, so it gets no destroy.
function buildGuest(port: ImpPort, routes: RouteRegistry, name: string, spec: SandboxSpec): Guest {
  const sandbox = buildImpSandbox({
    port,
    routes,
    guestToolPort: GUEST_TOOL_PORT,
    killGraceMs: STOP_GRACE_MS,
    id: name,
    spec,
  });

  return {
    exec: sandbox.exec,
    spawn: sandbox.spawn,
    copyIn: sandbox.copyIn,
    copyOut: sandbox.copyOut,
    readFilePaths: sandbox.readFilePaths,
    readMemoryKills: sandbox.readMemoryKills,
  };
}
