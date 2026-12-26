import { expect, test } from 'bun:test';
import { manualClock } from '@heynixie/kernel/test-utils';
import { createSecretScrub } from '../scrub/create-secret-scrub.ts';
import { sendLostRevoke } from './send-lost-revoke.ts';
import type { GrantSite } from './types.ts';

test('it ends no token once a sign-in that shares the grant is kept while the way out opens', async () => {
  const opened = Promise.withResolvers<void>();
  const grants = { isShared: false };
  const sent: string[] = [];

  const send = (url: string): Promise<Response> => {
    sent.push(url);

    return Promise.resolve(new Response(''));
  };

  const grant: GrantSite = {
    tokenURL: 'https://accounts.test/token',
    revokeURL: 'https://accounts.test/revoke',
    origins: ['https://accounts.test'],
    clientID: 'nixie-garden',
    openNetwork: async () => {
      await opened.promise;

      return {
        network: { fetch: send, connect: () => Promise.reject(new Error('no socket here')) },
        refused: [],
        close: () => {},
      };
    },
  };

  const revoking = sendLostRevoke({ clock: manualClock(0), scrub: createSecretScrub() }, grant, {
    token: 'refresh-turnip-1',
    runsWhileHeld: false,
    signal: new AbortController().signal,
    readIsShared: () => Promise.resolve(grants.isShared),
  });

  grants.isShared = true;

  opened.resolve();

  await revoking;

  expect(sent).toStrictEqual([]);
});
