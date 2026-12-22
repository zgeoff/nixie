import type { Service } from '@heynixie/kernel';
import { sandboxes } from '@heynixie/sandboxes';
import type { SandboxesOptions } from '@heynixie/sandboxes';
import { timers } from '@heynixie/timers';
import type { NixieRuntime } from '../types.ts';

interface NixieServices {
  readonly services: readonly Service[];

  // Whether a sandbox can be opened now. true for a plan with no runtime, which opens none.
  readonly readIsHostReady: () => boolean;
}

// The services nixie turns on. The timers read times in the configured zone. The sandboxes service
// runs only with a runtime, which a start with a model has.
export function buildNixieServices(
  zone: string,
  runtime: NixieRuntime | null,
  onSandboxFailure: SandboxesOptions['onFailure'],
): NixieServices {
  const timing = timers.create({ readZone: () => Promise.resolve(zone) });

  if (runtime === null) {
    return { services: [timing], readIsHostReady: () => true };
  }

  const boxes = sandboxes.create({ runtime, onFailure: onSandboxFailure });

  return { services: [timing, boxes], readIsHostReady: boxes.readIsHostReady };
}
