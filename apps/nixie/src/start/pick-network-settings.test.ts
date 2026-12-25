import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openNetwork } from '@heynixie/network';
import type { Network } from '@heynixie/network';
import { writeInstalledStore } from '../test-utils/write-installed-store.ts';
import { pickNetworkSettings } from './pick-network-settings.ts';
import { startSecretProbeHost } from './test-utils/start-secret-probe-host.ts';

// Opens the network a start opens with the settings, whose resolver maps every name to
// 93.184.216.34 and records each lookup, and starts the host with a probe that fetches
// https://shed.example with a sealed secret.
function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-denied-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const lookups: string[] = [];

  return {
    lookups,
    openNetwork: (settings: Parameters<typeof pickNetworkSettings>[0]) =>
      openNetwork({
        ...pickNetworkSettings(settings),
        resolveHost: (host) => {
          lookups.push(host);

          return Promise.resolve(['93.184.216.34']);
        },
      }),
    startProbe: async (network: Network) =>
      startSecretProbeHost({
        store: await writeInstalledStore(folder),
        origin: 'https://shed.example',
        network,
      }),

    // Starts the host on the real network it opens with the settings, with a probe whose site is the
    // address 93.184.216.34, so the secrets service's renewal there finds no name to look up.
    startOnOwnNetwork: async (settings: Parameters<typeof pickNetworkSettings>[0]) =>
      startSecretProbeHost({
        store: await writeInstalledStore(folder),
        origin: 'https://93.184.216.34',
        networkSettings: pickNetworkSettings(settings),
      }),
  };
}

test("it keeps the host's own addresses apart from the deny list", () => {
  const picked = pickNetworkSettings({
    NIXIE_HOST_ADDRESSES: ['203.0.113.7/24', '2001:db8::7/64'],
    NIXIE_EGRESS_DENY: ['198.51.100.0/24', '192.0.2.9'],
    NIXIE_LOCAL_ORIGINS: ['http://localhost:11434'],
  });

  expect(picked).toStrictEqual({
    hostAddresses: ['203.0.113.7/24', '2001:db8::7/64'],
    deniedRanges: ['198.51.100.0/24', '192.0.2.9'],
    localOrigins: ['http://localhost:11434'],
  });
});

test('it names no range and no origin when no setting is set', () => {
  expect(pickNetworkSettings({})).toStrictEqual({
    hostAddresses: [],
    deniedRanges: [],
    localOrigins: [],
  });
});

test('it refuses a renewal to a name that resolves into the deny list, before any connection', async () => {
  const ctx = setupTest();

  const probe = await ctx.startProbe(ctx.openNetwork({ NIXIE_EGRESS_DENY: ['93.184.216.0/24'] }));
  const sent = await probe.put('shed-token-larkspur');
  const kept = await probe.read(sent);

  // A start reads the exchange rates too, from a site of its own.
  const lookups = ctx.lookups.filter((host) => host.endsWith('.example'));

  expect({ kept, lookups }).toStrictEqual({
    kept: {
      kind: 'done',
      actionID: expect.any(String),
      sources: [],
      value: {
        input: { kind: 'present', value: { ref: sent } },
        card: null,
        result: {
          kind: 'sent',
          actionID: expect.any(String),
          sources: [],
          outcome: { kind: 'failed', reason: expect.stringContaining('93.184.216.34') },
        },
      },
    },
    lookups: ['shed.example'],
  });
});

test("it refuses the secrets service's renewal to an address on the deny list, on the network a start opens", async () => {
  const ctx = setupTest();

  const probe = await ctx.startOnOwnNetwork({ NIXIE_EGRESS_DENY: ['93.184.216.0/24'] });
  const sent = await probe.put('shed-token-larkspur');
  const kept = await probe.read(sent);

  expect(kept).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    sources: [],
    value: {
      input: { kind: 'present', value: { ref: sent } },
      card: null,
      result: {
        kind: 'sent',
        actionID: expect.any(String),
        sources: [],
        outcome: { kind: 'failed', reason: expect.stringContaining('93.184.216.34') },
      },
    },
  });
});
