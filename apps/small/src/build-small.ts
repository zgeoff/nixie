import { createDevices } from '@heynixie/devices';
import { createHealth, createWorkCheck } from '@heynixie/health';
import type { HealthOptions } from '@heynixie/health';
import { createKernelPorts, defineCapabilities } from '@heynixie/kernel';
import type { HostPlan, Log, OperationsOf } from '@heynixie/kernel';
import { LIMITS } from './constants.ts';
import { decide } from './decide.ts';
import type { Actors } from './types.ts';

export interface SmallOptions extends HealthOptions {
  readonly log: Log;
}

// The small distribution, from top to bottom. An install and a start both call it.
export function buildSmall(actors: Actors, options: SmallOptions) {
  const ports = createKernelPorts();

  const signedIn = createDevices({
    onPasskeyAdded: [],
    onPasskeyEnd: [],
    readPasskeyNeeds: null,
    sessionKinds: [{ name: 'app', actor: actors.owner, hasFeed: true }],

    // It serves no browser, so nobody taps.
    origin: null,
    transport: 'http',
  });

  const health = createHealth({
    checks: [...options.checks, createWorkCheck(ports.readStatus)],
    clock: options.clock,
  });

  const features = [health.feature] as const;
  const services = [signedIn] as const;

  // One row for every operation installed. A missing or unknown row is a type error.
  const capabilities = defineCapabilities<OperationsOf<typeof features, typeof services>>(features)(
    {
      'devices.issue-code': ['you'],
      'devices.list': ['you'],
      'devices.rename': ['you'],
      'devices.revoke': ['you'],
      'devices.sign-out': ['you'],
      'devices.list-passkeys': ['you'],
      'devices.revoke-passkey': ['you'],
      'devices.read-lock': ['you'],
      'devices.lock': ['you'],
      'devices.set-auto-lock': ['you'],
      'devices.issue-operator-code': ['host'],
      'devices.sign-out-all': ['host'],
      'devices.enrol': ['sign-in'],
      'health.read': ['you'],
      'kernel.activity': ['you'],
      'kernel.actors': ['you'],
      'kernel.answer': ['you'],
      'kernel.forget': ['you'],
      'kernel.mark-seen': ['you'],
      'kernel.pause': ['you'],
      'kernel.questions': ['you'],
      'kernel.result': ['you'],
      'kernel.resume': ['you'],
      'kernel.status': ['you'],

      // Only the asker takes a question back, and nobody here asks one.
      'kernel.withdraw': [],
    },
  );

  const runsFreely = new Set([actors.owner.id, actors.host.id, actors['sign-in'].id]);

  const plan: HostPlan<typeof features, typeof services> = {
    features,
    services,
    capabilities,
    policy: signedIn.guard((_wired, input) => Promise.resolve(decide(input, runsFreely))),
    you: actors.owner.id,
    whenUnknown: { read: 'fail', change: 'ask' },

    // No thread waits for a late result, and no secret is kept.
    outbox: () => Promise.resolve({ kind: 'delivered' }),
    scrubText: (text) => text,
    scrubPayload: (event) => event.payload,
    log: options.log,
    ports,
    ...LIMITS,
  };

  return { plan, capabilities, signedIn, health };
}
