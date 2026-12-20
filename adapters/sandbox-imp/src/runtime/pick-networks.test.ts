import { expect, test } from 'bun:test';
import { pickNetworks } from './pick-networks.ts';

test.each([
  { isEgressEnforced: true, hasPublicEgress: true, networks: ['none', 'public'] },
  { isEgressEnforced: true, hasPublicEgress: false, networks: ['none'] },
  { isEgressEnforced: false, hasPublicEgress: true, networks: [] },
  { isEgressEnforced: false, hasPublicEgress: false, networks: [] },
])(
  'it offers $networks when impd enforces egress is $isEgressEnforced and has public egress is $hasPublicEgress',
  (row) => {
    const networks = pickNetworks({
      hasBackupOptOut: true,
      isEgressEnforced: row.isEgressEnforced,
      hasPublicEgress: row.hasPublicEgress,
    });

    expect(networks).toStrictEqual(row.networks);
  },
);
