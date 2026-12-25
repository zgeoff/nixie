import type { SandboxRuntime } from '@heynixie/sandbox';
import type { ProcessSandboxes } from '@heynixie/sandbox/test-utils';
import type { NixieSandboxImages } from '../start/open-nixie-model.ts';

export interface SplitRuntimePlan {
  // Runs the model's sandboxes, which need no Docker.
  readonly processes: ProcessSandboxes;

  // Runs every other sandbox, which holds the model's code or the program that draws.
  readonly containers: SandboxRuntime;
  readonly images: NixieSandboxImages;
}

// The one runtime a nixie under test runs its sandboxes on, split between two. The containers
// get the reference of each image, because only impd holds an image under nixie's name for it.
export function buildSplitRuntime(plan: SplitRuntimePlan): SandboxRuntime {
  const resolveRuntime = (id: string): SandboxRuntime =>
    plan.processes.probeHeld(id) ? plan.processes : plan.containers;

  const resolveRef = (name: string): string =>
    [plan.images.code, plan.images.render].find((image) => image?.name === name)?.ref ?? name;

  return {
    networks: ['none'],
    create: (id, spec, answer) =>
      spec.image === plan.images.model.name
        ? plan.processes.create(id, spec, answer)
        : plan.containers.create(id, { ...spec, image: resolveRef(spec.image) }, answer),
    open: (id, spec, answer) => resolveRuntime(id).open(id, spec, answer),
    sleep: (id) => resolveRuntime(id).sleep(id),
    destroy: (id) => resolveRuntime(id).destroy(id),
    ping: (signal) => plan.containers.ping(signal),
    takeImage: (image, signal) =>
      image === plan.images.model.name
        ? plan.processes.takeImage(image, signal)
        : plan.containers.takeImage(resolveRef(image), signal),
  };
}
