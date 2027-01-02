import { expect, test } from 'bun:test';
import { defineFeature } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { secrets } from '../service/secrets.ts';
import type { Binding } from '../types.ts';
import { buildTestBrowsers } from './build-test-browsers.ts';
import { seedSignIn } from './seed-sign-in.ts';

test('it keeps the sign-in beside the sites that the secret has', async () => {
  const kit = defineFeature<object>()({
    name: 'post',
    subjects: {},
    migrations: [],
    uses: { account: secrets.use({ type: 'account' }) },
  });

  const host = await startTestHost({
    features: [kit.feature({ operations: {} })],
    services: [secrets.create({ browsers: buildTestBrowsers(), alsoKnown: new Set() })],
  });

  const sites = {
    origins: ['https://mail.test'],
    methods: ['GET'],
    placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
  } satisfies Binding;

  const signIn = {
    tokenURL: 'https://accounts.test/token',
    origins: ['https://accounts.test'],
    clientID: 'nixie-garden',
  };

  const added = await host.host.writePorts((wired) =>
    kit.uses.account.put({ wired }, { value: 'refresh-parsnip-1', label: 'mail', sites }),
  );

  await seedSignIn(host, added.ref, signIn);

  const kept = await host.readKindPayloads('secrets.sites-changed');

  expect(kept.at(-1)).toStrictEqual({ kind: 'present', payload: { sites, signIn } });
});
