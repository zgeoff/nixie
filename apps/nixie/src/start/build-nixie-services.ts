import type { Service } from '@heynixie/kernel';
import { sandboxes } from '@heynixie/sandboxes';
import type { SandboxesOptions } from '@heynixie/sandboxes';
import { timers } from '@heynixie/timers';
import type { NixieRuntime } from '../types.ts';

// The services nixie turns on. The timers read times in the configured zone. The sandboxes service
// runs only with a runtime, which a start with a model has.
export function buildNixieServices(
  zone: string,
  runtime: NixieRuntime | null,
  onSandboxFailure: SandboxesOptions['onFailure'],
): readonly Service[] {
  const timing = timers.create({ readZone: () => Promise.resolve(zone) });

  if (runtime === null) {
    return [timing];
  }

  return [timing, sandboxes.create({ runtime, onFailure: onSandboxFailure })];
}
