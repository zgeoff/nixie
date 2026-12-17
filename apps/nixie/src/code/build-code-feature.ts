import { code } from '@heynixie/code';
import type { CodeOptions } from '@heynixie/code';

// Where the model's code runs: sandboxes holding the code image under its name.
export interface NixieCodeRunner {
  readonly sandboxes: CodeOptions['sandboxes'];
  readonly image: string;
}

export interface CodeWiring {
  readonly runner: NixieCodeRunner | undefined;
  readonly deliver: CodeOptions['deliver'];

  // the host's clock, which times each run and stamps its records
  readonly clock: CodeOptions['clock'];

  // the conversation's thread, which keeps a file unless a task's thread caused its run
  readonly homeThreadID: string;
}

// The code operations the assistant's tools reach, in the conversation and in a task, as v1's
// code.run and file.send were. Reading a file's bytes is the client's, and forgetting a run the owner's.
export const CODE_REACH = ['code.run', 'code.send-file'] as const;

// The code feature as the distribution wires it. Without a runner every run refuses and says that
// nixie has no code image.
export function buildCodeFeature(wiring: CodeWiring) {
  return code({
    sandboxes: wiring.runner?.sandboxes ?? null,
    image: wiring.runner?.image ?? '',
    clock: wiring.clock,
    deliver: wiring.deliver,
    homeThreadID: wiring.homeThreadID,
  });
}
