import { code } from '@heynixie/code';
import type { CodeInputPorts, CodeOptions } from '@heynixie/code';
import type { NixieRuntime } from '../types.ts';

// Where the model's code runs: the runtime the sandboxes service makes each run's sandbox on, which
// holds the code image under its name.
export interface NixieCodeRunner {
  readonly runtime: NixieRuntime;
  readonly image: string;
}

export interface CodeWiring extends CodeInputPorts {
  readonly runner: NixieCodeRunner | undefined;

  // The inbox that hears of each file the assistant sends.
  readonly readShownInboxID: CodeOptions['readShownInboxID'];

  // the host's clock, which times each run and stamps its records
  readonly clock: CodeOptions['clock'];
  readonly onFailure: CodeOptions['onFailure'];
}

// The code feature as the distribution wires it. Without a runner it uses no sandboxes: every code
// run refuses and says that nixie has no code image, and files still send.
export function buildCodeFeature(wiring: CodeWiring) {
  const { runner, ...options } = wiring;

  return code({ ...options, image: runner?.image ?? null });
}
