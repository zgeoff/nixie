import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AddressRefusedError, openNetwork } from '@heynixie/network';
import type { WaysOut } from '@heynixie/network';
import { writeInstalledStore } from '../test-utils/write-installed-store.ts';
import { pickDeniedRanges } from './pick-denied-ranges.ts';
import { startSecretProbeHost } from './test-utils/start-secret-probe-host.ts';

// Opens the network a start opens with the ranges the settings name, whose resolver maps every name
// to 93.184.216.34 and records each lookup, and starts the host on a network with a probe that
// fetches https://shed.example with a sealed secret.
function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-denied-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const lookups: string[] = [];

  return {
    lookups,
    openNetwork: (settings: Parameters<typeof pickDeniedRanges>[0]) =>
      openNetwork({
        deniedRanges: pickDeniedRanges(settings),
        resolveHost: (host) => {
          lookups.push(host);

          return Promise.resolve(['93.184.216.34']);
        },
      }),
    startProbe: async (network: WaysOut) =>
      startSecretProbeHost({
        store: await writeInstalledStore(folder),
        origin: 'https://shed.example',
        network,
      }),

    // Starts the host on the real network it opens with the picked ranges, with a probe whose site
    // is the address 93.184.216.34, so the vault's renewal there finds no name to look up.
    startOnOwnNetwork: async (settings: Parameters<typeof pickDeniedRanges>[0]) =>
      startSecretProbeHost({
        store: await writeInstalledStore(folder),
        origin: 'https://93.184.216.34',
        network: {
          fetch: () => Promise.reject(new Error('the probe read went out')),
          connect: () => Promise.reject(new Error('the probe read went out')),
        },
        deniedRanges: pickDeniedRanges(settings),
      }),
  };
}

test('it takes the host addresses, then the deny list', () => {
  const picked = pickDeniedRanges({
    NIXIE_HOST_ADDRESSES: ['203.0.113.7/24', '2001:db8::7/64'],
    NIXIE_EGRESS_DENY: ['198.51.100.0/24', '192.0.2.9'],
  });

  expect(picked).toStrictEqual([
    '203.0.113.7/24',
    '2001:db8::7/64',
    '198.51.100.0/24',
    '192.0.2.9',
  ]);
});

test('it denies no range when neither setting is set', () => {
  expect(pickDeniedRanges({})).toStrictEqual([]);
});

test('it refuses a fetch with a sealed secret to a name that resolves into the deny list, before any connection', async () => {
  const ctx = setupTest();

  const probe = await ctx.startProbe(ctx.openNetwork({ NIXIE_EGRESS_DENY: ['93.184.216.0/24'] }));
  const sent = await probe.put('shed-token-larkspur');
  const kept = await probe.read(sent);

  expect({ kept, lookups: ctx.lookups }).toStrictEqual({
    kept: {
      kind: 'done',
      actionID: expect.any(String),
      sources: [],
      value: {
        input: { kind: 'present', value: { ref: sent } },
        result: {
          kind: 'failed',
          actionID: expect.any(String),
          reason:
            'prepare failed: shed.example resolves to 93.184.216.34, which is not a public address',
        },
      },
    },
    lookups: ['shed.example'],
  });
});

test("it refuses the vault's renewal to an address on the deny list, on the network a start opens", async () => {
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
      result: {
        kind: 'failed',
        actionID: expect.any(String),
        reason:
          'prepare failed: 93.184.216.34 resolves to 93.184.216.34, which is not a public address',
      },
    },
  });
});

test('it refuses a send to an address on the deny list before it connects', async () => {
  const ctx = setupTest();
  const network = ctx.openNetwork({ NIXIE_EGRESS_DENY: ['93.184.216.0/24'] });
  const sent = network.fetch('https://93.184.216.34/shed', { signal: AbortSignal.abort() });

  await expect(sent).rejects.toThrowWithMessage(
    AddressRefusedError,
    '93.184.216.34 resolves to 93.184.216.34, which is not a public address',
  );
});

test('it passes a public address off the deny list through the check, to a send called off before it connects', async () => {
  const ctx = setupTest();
  const network = ctx.openNetwork({ NIXIE_EGRESS_DENY: ['93.184.216.0/24'] });
  const sent = network.fetch('https://93.184.217.34/shed', { signal: AbortSignal.abort() });

  await expect(sent).rejects.toMatchObject({ name: 'AbortError' });
});
