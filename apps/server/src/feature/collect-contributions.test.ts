import { expect, expectTypeOf, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readPackageBodyFields } from '@heynixie/devices';
import { readVaultBodyFields } from '@heynixie/vault';
import { toolGroup } from '../conversation/tool-group';
import { loadDeploymentConfig } from '../deployment/load-deployment-config';
import { bodyFieldReader } from '../server/body-field-reader';
import type { BootFileExtras } from '../test-utils/write-boot-files';
import { writeBootFiles } from '../test-utils/write-boot-files';
import { buildServerWakeSources } from '../triggers/build-server-wake-sources';
import { vaultFeature } from '../vault/vault-feature';
import { walletFeature } from '../wallet/wallet-feature';
import { collectContributions } from './collect-contributions';
import { createSlot } from './create-slot';
import { listFeaturesOn } from './list-features-on';
import type { serverFeatures } from './server-features';
import { devicesFeature, googleFeature, mailFeature, storedProposals } from './server-features';
import type { FeatureProvider, StaticFeature } from './types';

async function setupTest() {
  const directory = await mkdtemp(join(tmpdir(), 'feature-selection-'));

  onTestFinished(() => rm(directory, { recursive: true, force: true }));

  return {
    loadConfig: async (extras: BootFileExtras) => {
      const files = await writeBootFiles(directory, 'http://127.0.0.1:9', extras);

      return loadDeploymentConfig(files.configPath);
    },
  };
}

test('it requires every registered provider in the production catalogue', () => {
  expectTypeOf<(typeof serverFeatures)[number]['id']>().toEqualTypeOf<
    'voice' | 'phone' | 'google' | 'devices' | 'vault' | 'always' | 'wallet' | 'mail'
  >();
});

test.each([
  { enabled: ['google'], count: 2 },
  { enabled: ['devices'], count: 2 },
  { enabled: ['devices', 'google'], count: 3 },
  { enabled: [], count: 1 },
  { enabled: ['mail'], count: 2 },
] as const)('it sets the number of readers to $count with $enabled enabled', async (row) => {
  const ctx = await setupTest();
  const config = await ctx.loadConfig({ config: [], secrets: [] });

  const selected = collectContributions(row.enabled, config);

  expect(bodyFieldReader.collect(selected)).toHaveLength(row.count);
});

test('it keeps card readers in declaration order when the server enables features in another order', async () => {
  const ctx = await setupTest();
  const config = await ctx.loadConfig({ config: [], secrets: [] });

  const google = googleFeature.provide();
  const code = storedProposals.provide();
  const mail = mailFeature.provide(config);

  const providers: readonly FeatureProvider[] = [
    { ...googleFeature, provide: () => google },
    devicesFeature,
    { ...storedProposals, provide: () => code },
    vaultFeature,
    walletFeature,
    { ...mailFeature, provide: () => mail },
  ];

  const selected = collectContributions(
    ['mail', 'wallet', 'vault', 'devices', 'google'],
    config,
    providers,
  );

  expect(bodyFieldReader.collect(selected)).toStrictEqual([
    ...bodyFieldReader.collect(google),
    readPackageBodyFields,
    ...bodyFieldReader.collect(code),
    readVaultBodyFields,
    expect.any(Function),
    ...bodyFieldReader.collect(mail),
  ]);
});

test('it supplies the wallet group and card reader beside contributions from other features', async () => {
  const ctx = await setupTest();
  const config = await ctx.loadConfig({ config: [], secrets: [] });

  const selected = collectContributions(['wallet', 'devices', 'voice'], config);

  expect({
    groups: toolGroup.collect(selected).map((group) => group.id),
    readers: bodyFieldReader.collect(selected),
  }).toStrictEqual({
    groups: ['calls', 'wallet'],
    readers: [readPackageBodyFields, expect.any(Function), expect.any(Function)],
  });
});

test('it lets mail supply a new consumer alongside its existing wake source and card reader', async () => {
  const ctx = await setupTest();

  const deliveryWindow = createSlot<number>();

  const deployment = await ctx.loadConfig({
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

  const providers: readonly StaticFeature[] = [
    storedProposals,
    {
      ...mailFeature,
      provide: (config) => [
        ...mailFeature.provide(config),
        deliveryWindow.provide(config.wake_rules.reply_expiry),
      ],
    },
  ];

  const selected = collectContributions(listFeaturesOn(deployment), deployment, providers);

  expect({
    windows: deliveryWindow.collect(selected),
    mail: [...buildServerWakeSources(selected).mail],
    readers: bodyFieldReader.collect(selected).length,
  }).toStrictEqual({ windows: [7_200_000], mail: [['mail', 'mail']], readers: 2 });
});

test('it gives a feature without a runtime only the deployment config', () => {
  expectTypeOf<Parameters<StaticFeature['provide']>['length']>().toEqualTypeOf<1>();
});
