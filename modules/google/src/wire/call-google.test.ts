import { expect, test } from 'bun:test';
import { defineFeature } from '@heynixie/kernel';
import type { FeatureNetwork } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { secrets } from '@heynixie/secrets';
import { buildTestBrowsers } from '@heynixie/secrets/test-utils';
import { toSettledResult } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { callGoogle } from './call-google.ts';

async function setupTest() {
  const service = secrets.create({ browsers: buildTestBrowsers(), alsoKnown: new Set() });

  const keeper = defineFeature<object>()({
    name: 'orchard',
    subjects: {},
    migrations: [],
    uses: { account: secrets.use({ type: 'account' }) },
  });

  const host = await startTestHost({
    features: [keeper.feature({ operations: {} })],
    services: [service],
  });

  const saved = await host.host.writePorts((wired) =>
    keeper.uses.account.put(
      { wired },
      {
        value: 'synthetic-orchard-access',
        label: 'Orchard',
        sites: {
          origins: ['https://gmail.googleapis.com', 'https://www.googleapis.com'],
          methods: ['GET', 'POST', 'PATCH', 'DELETE'],
          placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
        },
      },
    ),
  );

  const signal = new AbortController().signal;

  const network: Pick<FeatureNetwork, 'fetch'> = {
    fetch: (url, options = {}) => {
      const { secret, ...init } = options;

      invariant(secret !== undefined, 'the Google request carries a sealed sign-in');

      return service.unsealing.fetch(secret, url, init, {
        signal,
        mayGoPlain: false,
        send: () => Promise.reject(new Error('no request may leave')),
      });
    },
  };

  return { network, signal, secret: keeper.uses.account.seal(saved.ref), nowMs: host.clock.now() };
}

test.each([
  { url: 'https://docs.googleapis.com/v1/documents/orchard', method: 'GET' },
  {
    url: 'https://sheets.googleapis.com/v4/spreadsheets/orchard/values:batchUpdate',
    method: 'POST',
  },
] as const)(
  'it asks you to sign in again when the sealed sign-in cannot reach $url',
  async (request) => {
    const ctx = await setupTest();
    const result = await toSettledResult(callGoogle(ctx, request));

    expect(result).toMatchObject({
      status: 'rejected',
      reason: {
        message:
          'Choose “Sign in again” on the Google page to use this account with Google Docs and Sheets.',
        changed: 'nothing',
        canClear: false,
      },
    });
  },
);

test('it keeps the sealed sign-in refusal for an unrelated origin', async () => {
  const ctx = await setupTest();

  const result = await toSettledResult(
    callGoogle(ctx, { url: 'https://calendar.googleapis.com/calendar/v3' }),
  );

  expect(result).toMatchObject({
    status: 'rejected',
    reason: {
      message:
        "the bound fetch refused a request to https://calendar.googleapis.com/calendar/v3, outside the binding's origins and paths",
      changed: 'nothing',
    },
  });
});
