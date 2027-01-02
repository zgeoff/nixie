import { expect, test } from 'bun:test';
import { defineFeature } from '@heynixie/kernel';
import { startTestHost, waitForQuiet } from '@heynixie/kernel/test-utils';
import { timers } from '@heynixie/timers';
import { accountsProjection } from '../state/accounts-projection.ts';
import { readAccounts } from '../state/read-accounts.ts';
import type { GoogleTables } from '../types.ts';
import { GOOGLE_MIGRATIONS } from './google-migrations.ts';

async function setupTest() {
  const errors: unknown[] = [];

  // Google as an earlier release ran it: it counted failed calls, and set a timer for its news.
  const due = timers.use<{
    readonly name: 'google';
    readonly tables: GoogleTables;
    readonly subjects: 'google.account';
  }>({ onDue: () => Promise.resolve() });

  const earlierKit = defineFeature<GoogleTables>()({
    name: 'google',
    subjects: { account: { shortIDPrefix: 'gac', forget: 'plain' } },
    migrations: GOOGLE_MIGRATIONS.slice(0, -1),
    uses: { due },
  });

  const earlier = {
    feature: earlierKit.feature({
      operations: {},
      projections: [
        earlierKit.projection({
          ...accountsProjection,
          kinds: [...accountsProjection.kinds, 'google.call-failed'],
          apply: () => Promise.resolve(),
        }),
      ],
    }),
    write: earlierKit.port(async (tx) => {
      const subject = tx.newSubject('google.account');

      await tx.append({ kind: 'google.call-failed', subject });
      await due.at(tx.wired, { key: 'broken/news', dueAtMs: tx.nowMs + 1000, payload: {} });
    }),
  };

  const currentKit = defineFeature<GoogleTables>()({
    name: 'google',
    subjects: { account: { shortIDPrefix: 'gac', forget: 'plain' } },
    migrations: GOOGLE_MIGRATIONS,
  });

  const current = currentKit.feature({
    operations: {},
    projections: [currentKit.projection(accountsProjection)],
  });

  const host = await startTestHost({
    features: [earlier.feature],
    services: [timers.create()],
    workers: 'running',
    log: (event, fields, level) => {
      if (level === 'error') {
        errors.push([event, fields]);
      }
    },
  });

  return { host, earlier, current, errors };
}

test('it starts on a store that holds a failed call and a news timer of an earlier release', async () => {
  const ctx = await setupTest();

  await ctx.host.write(ctx.earlier.feature, (tx) => ctx.earlier.write(tx.wired));

  const host = await ctx.host.restart([ctx.current], [timers.create()]);

  host.clock.advance(60_000);

  await waitForQuiet();

  const accounts = await host.read(ctx.current, readAccounts);

  expect({ accounts, errors: ctx.errors }).toStrictEqual({ accounts: [], errors: [] });
});
