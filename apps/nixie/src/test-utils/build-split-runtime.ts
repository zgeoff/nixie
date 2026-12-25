import type { SandboxRuntime } from '@heynixie/sandbox';
import type { ProcessSandboxes } from '@heynixie/sandbox/test-utils';
import type { NixieSandboxImages } from '../start/open-nixie-model.ts';

// A runtime for the sandboxes of one image, under the image's own reference, because only impd holds
// an image under nixie's name for it.
interface ImageRuntime {
  readonly runtime: SandboxRuntime;
  readonly ref: string;
}

export interface SplitRuntimePlan {
  // Runs the model's sandboxes, which need no Docker.
  readonly processes: ProcessSandboxes;

  // Run the sandboxes of the model's code, of the program that draws and of the computer. Left out
  // for a nixie without one.
  readonly code?: ImageRuntime;
  readonly render?: ImageRuntime;
  readonly computer?: ImageRuntime;
  readonly images: NixieSandboxImages;
}

// The one runtime a nixie under test runs its sandboxes on, split between those of its images.
export function buildSplitRuntime(plan: SplitRuntimePlan): SandboxRuntime {
  const processes: ImageRuntime = { runtime: plan.processes, ref: plan.images.model.name };

  // The runtime that made or opened each sandbox, since the last start.
  const holders = new Map<string, SandboxRuntime>();

  const pickImage = (image: string): ImageRuntime => {
    if (plan.computer !== undefined && image === plan.images.computer?.name) {
      return plan.computer;
    }

    if (plan.render !== undefined && image === plan.images.render?.name) {
      return plan.render;
    }

    return plan.code !== undefined && image === plan.images.code?.name ? plan.code : processes;
  };

  const others = [plan.code, plan.render, plan.computer].filter((each) => each !== undefined);

  // Every Docker runtime finds a container by its sandbox, whichever of them made it.
  const resolveRuntime = (id: string): SandboxRuntime =>
    holders.get(id) ??
    (plan.processes.probeHeld(id) ? plan.processes : (others[0]?.runtime ?? plan.processes));

  return {
    networks: plan.computer === undefined ? ['none'] : ['none', 'public'],
    create: (id, spec, answer, forwards) => {
      const picked = pickImage(spec.image);

      holders.set(id, picked.runtime);

      return picked.runtime.create(id, { ...spec, image: picked.ref }, answer, forwards);
    },
    open: (id, spec, answer, forwards) => {
      const picked = pickImage(spec.image);

      holders.set(id, picked.runtime);

      return picked.runtime.open(id, { ...spec, image: picked.ref }, answer, forwards);
    },
    sleep: (id) => resolveRuntime(id).sleep(id),
    destroy: (id) => resolveRuntime(id).destroy(id),
    ping: async (signal) => {
      await Promise.all(others.map((each) => each.runtime.ping(signal)));
    },
    takeImage: (image, signal) => {
      const picked = pickImage(image);

      return picked.runtime.takeImage(picked.ref, signal);
    },
  };
}
