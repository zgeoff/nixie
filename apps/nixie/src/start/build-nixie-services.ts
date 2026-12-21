import type { Service } from '@heynixie/kernel';
import { sandboxes } from '@heynixie/sandboxes';
import type { SandboxFailure } from '@heynixie/sandboxes';
import { timers } from '@heynixie/timers';
import type { NixieCodeRunner } from '../code/build-code-feature.ts';

// The services nixie turns on. The timers read times in the configured zone. The sandboxes service
// runs only with a code runner, since the code feature is the only one that opens a sandbox.
export function buildNixieServices(zone: string, code: NixieCodeRunner | null): readonly Service[] {
  const timing = timers.create({ readZone: () => Promise.resolve(zone) });

  if (code === null) {
    return [timing];
  }

  return [timing, sandboxes.create({ runtime: code.runtime, onFailure: warnSandboxFailure })];
}

// The service tries the step again, so this only tells the operator.
function warnSandboxFailure(failure: SandboxFailure): void {
  console.warn(
    `sandbox warning: could not ${failure.doing} the sandbox ${failure.sandboxID}: ${String(failure.error)}`,
  );
}
