import { expect, test } from 'bun:test';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { openEventLog } from '@heynixie/events';
import { openInstalledStore } from '@heynixie/store-sqlite';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { systemClock } from '@zgeoff/std';
import { createTempDir } from '@zgeoff/testing/fs';
import invariant from 'tiny-invariant';
import { systemIDs } from '../../start/system-ids.ts';
import { openNewInlineStore } from '../open-new-inline-store.ts';
import { installWithToolServer } from './install-with-tool-server.ts';

async function setupTest() {
  const folder = createTempDir('signed-in-server');

  const files = {
    dataPath: join(folder.path, 'nixie.db'),
    rootKeyPath: join(folder.path, 'root.key'),
  };

  await writeFile(files.rootKeyPath, crypto.getRandomValues(new Uint8Array(32)), { mode: 0o600 });

  const server = {
    name: 'orchard',
    url: 'https://orchard.example/mcp',
    about: 'Counts trees.',
    clientID: 'orchard',
    scopes: ['trees.read'],
    site: {
      issuer: 'https://orchard.example',
      authorizeURL: 'https://orchard.example/authorize',
      tokenURL: 'https://orchard.example/token',
    },
    refreshToken: 'orchard-test-token',
  };

  return {
    install: () =>
      installWithToolServer(files, server, {
        clock: systemClock,
        log: throwHookFailure,
        openStore: openNewInlineStore,
      }),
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
          const events = await log.read(tx, { limit: 6 });

          return events.map((event) => [event.kind, event.origin]);
        });
      } finally {
        await opened.store.close();
      }
    },
  };
}

test('it seeds a signed-in server before the first native starter rule', async () => {
  const ctx = await setupTest();

  await ctx.install();

  const history = await ctx.readHistory();

  expect(history).toStrictEqual([
    ['secrets.secret-stored', 'imported'],
    ['secrets.sites-changed', 'imported'],
    ['mcp.connected', 'imported'],
    ['mcp.sign-in-found', 'imported'],
    ['mcp.signed-in', 'imported'],
    [expect.any(String), 'native'],
  ]);
});
