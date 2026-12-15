import { expect, expectTypeOf, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readPackageBodyFields } from '@heynixie/devices';
import { readVaultBodyFields } from '@heynixie/vault';
import { readWalletBodyFields } from '@heynixie/wallet';
import { toolGroup } from '../conversation/tool-group';
import { loadDeploymentConfig } from '../deployment/load-deployment-config';
import { bodyFieldReader } from '../server/body-field-reader';
import { writeBootFiles } from '../test-utils/write-boot-files';
import { buildServerWakeSources } from '../triggers/build-server-wake-sources';
import { collectContributions } from './collect-contributions';
import { createSlot } from './create-slot';
import { listFeaturesOn } from './list-features-on';
import { serverProviders } from './server-providers';
import type { ServerProviders } from './types';

async function setupTest() {
  const directory = await mkdtemp(join(tmpdir(), 'feature-selection-'));

  onTestFinished(() => rm(directory, { recursive: true, force: true }));

  const files = await writeBootFiles(directory, 'http://127.0.0.1:9', {
    isGoogleOff: true,
    isDevicesOff: true,
    config: [
      'mail:',
      '  address: assistant@museum.example.org',
      'wake_rules:',
      '  reply_expiry: 2h',
    ],
    secrets: [],
  });

  return { config: await loadDeploymentConfig(files.configPath) };
}

test('it requires every registered provider in the production catalogue', () => {
  expectTypeOf<Omit<ServerProviders, 'wallet'>>().not.toExtend<ServerProviders>();
  expectTypeOf<ServerProviders>().toExtend<Required<ServerProviders>>();
});

test.each([
  { enabled: ['google'], count: 2 },
  { enabled: ['devices'], count: 2 },
  { enabled: ['devices', 'google'], count: 3 },
  { enabled: [], count: 1 },
  { enabled: ['mail'], count: 2 },
] as const)('it sets the number of readers to $count with $enabled enabled', async (row) => {
  const ctx = await setupTest();

  const selected = collectContributions(row.enabled, ctx.config);

  expect(bodyFieldReader.collect(selected)).toHaveLength(row.count);
});

test('it keeps card readers in declaration order when the server enables features in another order', async () => {
  const ctx = await setupTest();

  const selected = collectContributions(
    ['mail', 'wallet', 'vault', 'devices', 'google'],
    ctx.config,
  );

  expect(bodyFieldReader.collect(selected)).toStrictEqual([
    expect.any(Function),
    readPackageBodyFields,
    expect.any(Function),
    readVaultBodyFields,
    readWalletBodyFields,
    expect.any(Function),
  ]);
});

test('it supplies the wallet group and card reader beside contributions from other features', async () => {
  const ctx = await setupTest();

  const selected = collectContributions(['wallet', 'devices', 'voice'], ctx.config);

  expect({
    groups: toolGroup.collect(selected).map((group) => group.id),
    readers: bodyFieldReader.collect(selected),
  }).toStrictEqual({
    groups: ['calls', 'wallet'],
    readers: [readPackageBodyFields, expect.any(Function), readWalletBodyFields],
  });
});

test('it lets mail supply a new consumer alongside its existing wake source and card reader', async () => {
  const ctx = await setupTest();

  const deliveryWindow = createSlot<number>();

  const providers: ServerProviders = {
    ...serverProviders,
    mail: (config) => [
      ...serverProviders.mail(config),
      deliveryWindow.provide(config.wake_rules.reply_expiry),
    ],
  };

  const selected = collectContributions(listFeaturesOn(ctx.config), ctx.config, providers);

  expect({
    windows: deliveryWindow.collect(selected),
    mail: [...buildServerWakeSources(selected).mail],
    readers: bodyFieldReader.collect(selected).length,
  }).toStrictEqual({ windows: [7_200_000], mail: [['mail', 'mail']], readers: 2 });
});
