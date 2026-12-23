import { devices } from '@heynixie/devices';
import { defineCapabilities } from '@heynixie/kernel';
import type { HostPlan, Log, OperationsOf } from '@heynixie/kernel';
import { LIMITS } from './constants.ts';
import { decide } from './decide.ts';
import type { Actors } from './types.ts';

// The small distribution, from top to bottom. An install and a start both call it.
export function buildSmall(actors: Actors, log: Log) {
  const signedIn = devices();
  const features = [signedIn.feature] as const;

  // One row for every operation installed. A missing or unknown row is a type error.
  const capabilities = defineCapabilities<OperationsOf<typeof features>>(features)({
    'devices.issue-code': ['you'],
    'devices.list': ['you'],
    'devices.revoke': ['you'],
    'devices.sign-out': ['you'],
    'devices.issue-operator-code': ['host'],
    'devices.enrol': ['sign-in'],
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
  });

  const runsFreely = new Set([actors.owner.id, actors.host.id, actors['sign-in'].id]);

  const plan: HostPlan<typeof features> = {
    features,
    capabilities,
    policy: (_wired, input) => Promise.resolve(decide(input, runsFreely)),
    whenUnknown: { read: 'fail', change: 'ask' },

    // No thread waits for a late result, and no secret is kept.
    outbox: () => Promise.resolve({ kind: 'delivered' }),
    scrubText: (text) => text,
    scrubPayload: (event) => event.payload,
    log,
    ...LIMITS,
  };

  return { plan, capabilities, signedIn };
}
