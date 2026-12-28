import { expect, test } from 'bun:test';
import { openEventLog } from '@heynixie/events';
import { resolveHostAddresses } from '@heynixie/network';
import { openTestNetwork } from '@heynixie/network/test-utils';
import { openInstalledStore } from '@heynixie/store-sqlite';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { systemClock } from '@zgeoff/std';
import { createTempDir } from '@zgeoff/testing/fs';
import invariant from 'tiny-invariant';
import { startSignInDoor } from '../../mcp/test-utils/start-sign-in-door.ts';
import type { NixieHost } from '../../start/open-nixie-host.ts';
import { systemIDs } from '../../start/system-ids.ts';
import { startInlineNixie } from '../../start/test-utils/start-inline-nixie.ts';
import { stopTestNixie } from '../../start/test-utils/stop-test-nixie.ts';
import { writeInstalledStore } from '../write-installed-store.ts';
import { connectToolServer } from './connect-tool-server.ts';

async function setupTest() {
  const folder = createTempDir('signed-in-server');

  const files = await writeInstalledStore(folder.path);
  const door = await startSignInDoor(() => Promise.resolve(new Response(null, { status: 503 })));

  const server = {
    name: 'orchard',
    url: door.url,
    about: 'Counts trees.',
    clientID: 'orchard',
    scopes: ['trees.read'],
  };

  return {
    server,
    withHost: async (run: (nixie: NixieHost) => Promise<void>) => {
      const started = await startInlineNixie(
        { ...files, homeZone: 'UTC' },
        {
          clock: systemClock,
          ids: systemIDs,
          origin: 'https://nixie.example',
          log: throwHookFailure,
          toolServerOrigins: [door.origin],
          openNetwork: (settings) =>
            openTestNetwork({ ...settings, resolveHost: resolveHostAddresses }, door.certificate),
        },
      );

      invariant(started.kind === 'started');

      try {
        await run(started.nixie);
      } finally {
        await stopTestNixie(started.nixie);
      }
    },
    readHistory: async () => {
      const opened = await openInstalledStore(files, { log: throwHookFailure });

      invariant(opened.kind === 'opened');

      try {
        const log = openEventLog({
          keyRing: opened.keyRing,
          ids: systemIDs,
          projections: [],
          inMemory: [],
        });

        return await opened.store.withReadTransaction(async (tx) => {
          const events = await log.read(tx, { limit: 1000 });

          return {
            origins: [...new Set(events.map((event) => event.origin))],
            steps: events
              .filter((event) =>
                [
                  'devices.passkey-added',
                  'mcp.connected',
                  'mcp.sign-in-found',
                  'mcp.sign-in-began',
                  'mcp.signed-in',
                  'devices.revoked',
                  'devices.passkey-ended',
                ].includes(event.kind),
              )
              .map((event) => event.kind),
          };
        });
      } finally {
        await opened.store.close();
      }
    },
  };
}

test('it signs in through native operations and retires the setup device and passkey', async () => {
  const ctx = await setupTest();

  await ctx.withHost(async (nixie) => {
    const setup = await connectToolServer(nixie, ctx.server);

    await setup.signOut();
  });

  const history = await ctx.readHistory();

  expect(history).toStrictEqual({
    origins: ['native'],
    steps: [
      'devices.passkey-added',
      'mcp.connected',
      'mcp.sign-in-found',
      'mcp.sign-in-began',
      'mcp.signed-in',
      'devices.revoked',
      'devices.passkey-ended',
    ],
  });
});

test('it retires the setup device and passkey when discovery describes another server', async () => {
  const ctx = await setupTest();

  await ctx.withHost(async (nixie) => {
    const other = { ...ctx.server, url: `${ctx.server.url}/other` };

    await expect(connectToolServer(nixie, other)).rejects.toThrow('discovery ended');
  });

  const history = await ctx.readHistory();

  expect(history).toStrictEqual({
    origins: ['native'],
    steps: ['devices.passkey-added', 'mcp.connected', 'devices.revoked', 'devices.passkey-ended'],
  });
});

test('it revokes the setup passkey even when the device can no longer sign out', async () => {
  const ctx = await setupTest();

  await ctx.withHost(async (nixie) => {
    const setup = await connectToolServer(nixie, ctx.server);

    await nixie.hostCommands.act('devices.sign-out-all', {});

    await expect(setup.signOut()).rejects.toThrow('the setup device stayed signed in');
  });

  const history = await ctx.readHistory();

  expect(history.steps.at(-1)).toBe('devices.passkey-ended');
});
