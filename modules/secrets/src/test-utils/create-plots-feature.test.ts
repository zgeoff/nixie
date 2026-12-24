import { expect, test } from 'bun:test';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { secrets } from '../service/secrets.ts';
import { createPlotsFeature } from './create-plots-feature.ts';

test('it begins a sign-in for the session that asked', async () => {
  const plots = createPlotsFeature({ heard: [], onKeep: { work: () => {} } });

  const service = secrets.create({
    alsoKnown: new Set(),
    browsers: {
      isSessionOpen: () => Promise.resolve(true),
      sessionType: 'garden.session',
      returnURL: 'https://nixie.test/sign-in/return',
    },
  });

  const testHost = await startTestHost({ features: [plots.feature], services: [service] });

  const begun = await testHost
    .capability(undefined, { cause: [{ type: 'garden.session', id: 'laptop' }] })
    .actByName('garden.connect', {}, {});

  expect(begun).toMatchObject({
    kind: 'done',
    value: { authorizeURL: expect.stringContaining('https://accounts.test/auth?') },
  });
});
