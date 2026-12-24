import type { SandboxRuntime } from '@heynixie/sandbox';
import type { ProcessSandboxes } from '@heynixie/sandbox/test-utils';
import type { NixieSandboxImages } from '../start/open-nixie-model.ts';

export interface SplitRuntimePlan {
  // Runs the model's sandboxes, which need no Docker.
  readonly processes: ProcessSandboxes;

  // Runs every other sandbox, which holds the model's code.
  readonly code: SandboxRuntime;
  readonly images: NixieSandboxImages;
}

// The one runtime a nixie under test runs its sandboxes on, split between two. The code runtime gets
// the reference of the code image, because only impd holds an image under nixie's name for it.
export function buildSplitRuntime(plan: SplitRuntimePlan): SandboxRuntime {
  const resolveRuntime = (id: string): SandboxRuntime =>
    plan.processes.probeHeld(id) ? plan.processes : plan.code;

  return {
    networks: ['none'],
    create: (id, spec, answer) =>
      spec.image === plan.images.model.name
        ? plan.processes.create(id, spec, answer)
        : plan.code.create(id, { ...spec, image: plan.images.code?.ref ?? spec.image }, answer),
    open: (id, spec, answer) => resolveRuntime(id).open(id, spec, answer),
    sleep: (id) => resolveRuntime(id).sleep(id),
    destroy: (id) => resolveRuntime(id).destroy(id),
    ping: (signal) => plan.code.ping(signal),
    takeImage: (image, signal) =>
      image === plan.images.model.name
        ? plan.processes.takeImage(image, signal)
        : plan.code.takeImage(plan.images.code?.ref ?? image, signal),
  };
}
