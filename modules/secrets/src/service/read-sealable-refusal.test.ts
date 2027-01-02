import { expect, test } from 'bun:test';
import { defineFeature } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import type { KeyHolder } from '../key-holder/types.ts';
import { buildTestBrowsers } from '../test-utils/build-test-browsers.ts';
import { secrets } from './secrets.ts';
import type { SecretsOptions } from './types.ts';

// Starts a kiosk that seals its passwords, with the plan's own holder of the keys.
function setupTest() {
  const kit = defineFeature<object>()({
    name: 'kiosk',
    subjects: {},
    migrations: [],
    uses: { passwords: secrets.sealable.use({ type: 'password' }) },
  });

  const keys: Omit<KeyHolder, 'feature'> = {
    howToOpen: 'Open it with the key under the pot.',
    readKey: () => Promise.resolve(null),
    takeKey: () => false,
    dropKeys: () => {},
  };

  return {
    start: (plan: Partial<Pick<SecretsOptions, 'keyHolder'>>) =>
      startTestHost({
        features: [kit.feature({ operations: {} })],
        services: [
          secrets.create({ browsers: buildTestBrowsers(), alsoKnown: new Set(), ...plan }),
        ],
      }),
    keys,
  };
}

test('it starts no feature that seals its secrets when nothing holds the keys', async () => {
  const ctx = setupTest();

  await expect(ctx.start({})).rejects.toThrow(
    'kiosk seals its secrets, and it is not the feature that holds the keys',
  );
});

test('it starts no feature that seals its secrets while another one holds the keys', async () => {
  const ctx = setupTest();

  await expect(ctx.start({ keyHolder: { ...ctx.keys, feature: 'shed' } })).rejects.toThrow(
    'kiosk seals its secrets, and it is not the feature that holds the keys',
  );
});

test('it starts the feature that holds the keys', async () => {
  const ctx = setupTest();

  const host = await ctx.start({ keyHolder: { ...ctx.keys, feature: 'kiosk' } });

  expect(host.notices).toStrictEqual([]);
});
