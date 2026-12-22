import { code } from '@heynixie/code';
import type { CodeOptions } from '@heynixie/code';
import type { NixieRuntime } from '../types.ts';

// Where the model's code runs: the runtime the sandboxes service makes each run's sandbox on, which
// holds the code image under its name.
export interface NixieCodeRunner {
  readonly runtime: NixieRuntime;
  readonly image: string;
}

export interface CodeWiring {
  readonly runner: NixieCodeRunner | undefined;

  // The thread that hears of each file the assistant sends.
  readonly threadID: CodeOptions['threadID'];

  // the host's clock, which times each run and stamps its records
  readonly clock: CodeOptions['clock'];
  readonly onFailure: CodeOptions['onFailure'];
  readonly scrubText: CodeOptions['scrubText'];
}

// The code feature as the distribution wires it. Without a runner it uses no sandboxes, and every
// run refuses and says that nixie has no code image.
export function buildCodeFeature(wiring: CodeWiring) {
  return code({
    image: wiring.runner?.image ?? null,
    clock: wiring.clock,
    threadID: wiring.threadID,
    onFailure: wiring.onFailure,
    scrubText: wiring.scrubText,
  });
}
