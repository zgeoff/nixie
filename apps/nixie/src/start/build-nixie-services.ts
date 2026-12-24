import type { HealthCheck, Service } from '@heynixie/kernel';
import { sandboxes } from '@heynixie/sandboxes';
import type { GuestProxies, GuestScan, SandboxHost, SandboxesOptions } from '@heynixie/sandboxes';
import { timers } from '@heynixie/timers';
import type { ZoneReads } from '../loop/build-nixie-assistant-features.ts';
import type { NixieRuntime } from '../types.ts';

interface NixieServices {
  readonly services: readonly Service[];

  // How the sandbox host is. Always ready for a plan with no runtime, which opens no sandbox.
  readonly readHost: () => SandboxHost;

  // What each of these services says of itself for the health of the whole.
  readonly checks: readonly HealthCheck[];
}

interface NixieBoxes {
  readonly runtime: NixieRuntime | null;

  // What sandboxes on the public web leave through. Null for a plan that starts no nixie.
  readonly guestProxies: GuestProxies | null;
  readonly scan: GuestScan;
  readonly onFailure: SandboxesOptions['onFailure'];
}

const NO_HOST: SandboxHost = { isReady: true, lastAnswerAtMs: null, reason: null };

// The services nixie turns on. The timers follow the user's zone. The sandboxes service runs
// only with a runtime, which a start with a model has.
export function buildNixieServices(
  readZone: ZoneReads['readZone'],
  own: NixieBoxes,
): NixieServices {
  const timing = timers.create({ readZone });

  if (own.runtime === null) {
    return { services: [timing], readHost: () => NO_HOST, checks: [] };
  }

  const boxes = sandboxes.create({
    runtime: own.runtime,
    ...(own.guestProxies === null ? {} : { guestProxies: own.guestProxies }),
    scan: own.scan,
    onFailure: own.onFailure,
  });

  return {
    services: [timing, boxes],
    readHost: boxes.readHost,
    checks: [boxes.healthCheck],
  };
}
