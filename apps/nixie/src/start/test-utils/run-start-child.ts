import type { OwnerSchema, Store } from '@heynixie/storage';
import { openSqliteStore } from '@heynixie/store-sqlite';
import { openBusyReader } from '@heynixie/store-sqlite/test-utils';
import { systemClock } from '@zgeoff/std';
import { installNixieHostAt } from '../install-nixie-host.ts';
import { openCopiedHost } from '../open-copied-host.ts';
import { openNixieHost } from '../open-nixie-host.ts';
import { openNixieKeyRing } from '../open-nixie-key-ring.ts';
import { openNixieStore } from '../open-nixie-store.ts';
import { startNixieHost } from '../start-nixie-host.ts';
import { systemIDs } from '../system-ids.ts';

// For the start's heavy tests; each mode prints one line. hold: start and hold the store. read: hold a
// read until SIGTERM. forget-then-die: die at the scrub after a forget. install-then-die: die once the
// first starter rule commits. upgrade-then-die: die inside one more migration, after the copy.
const [mode, dataPath, rootKeyPath = '', ruleID = ''] = process.argv.slice(2);
const MODES = ['hold', 'forget-then-die', 'read', 'install-then-die', 'upgrade-then-die'];

if (dataPath === undefined || mode === undefined || !MODES.includes(mode)) {
  throw new Error(
    'usage: run-start-child.ts hold|forget-then-die|read|install-then-die|upgrade-then-die <data path> [root key] [rule ID]',
  );
}

const config = { dataPath, rootKeyPath, zone: 'UTC' };

const deps = {
  clock: systemClock,
  ids: systemIDs,
  onCommitHookError: (error: unknown) => {
    throw error;
  },
};

if (mode === 'hold') {
  const started = await startNixieHost(config, deps);

  const line =
    started.kind === 'started' ? 'ready\n' : `refused ${started.reason}: ${started.detail}\n`;

  process.stdout.write(line);

  // Keeps the process, and with it the host and its store, alive until the test kills it.
  setInterval(() => {
    void started;
  }, 60_000);
} else if (mode === 'install-then-die') {
  const installed = await installNixieHostAt(config, deps, {
    afterStarterRule: () => {
      process.stdout.write('seeded-one\n');
      process.kill(process.pid, 'SIGKILL');

      return new Promise(() => {});
    },
  });

  process.stdout.write(`no kill during the install: ${installed.kind}\n`);
} else if (mode === 'upgrade-then-die') {
  // The release's one new migration, which the process dies inside, with its table half made.
  const added: OwnerSchema = {
    name: 'shed',
    migrations: [
      {
        name: 'create-rows',
        up: async (db) => {
          await db.schema.createTable('shed_rows').addColumn('id', 'text').execute();

          // The store's check runs up on a database with no rows first, which must not die.
          const tables = await db.introspection.getTables();

          if (!tables.some((table) => table.name === 'shed_rows')) {
            return;
          }

          process.stdout.write('migrating\n');
          process.kill(process.pid, 'SIGKILL');

          await new Promise(() => {});
        },
      },
    ],
  };

  const opened = await openNixieStore(config, deps);

  if (opened.kind === 'refused') {
    throw new Error(`the store did not open: ${opened.reason}`);
  }

  const inner = opened.store;

  const store: Store = {
    ...inner,
    readMigrations: (owners) => inner.readMigrations([...owners, added]),
    runMigrations: (owners, atMs) => inner.runMigrations([...owners, added], atMs),
  };

  const started = await openCopiedHost(store, opened.keyRing, { ...config, webDir: null }, deps);

  process.stdout.write(`no kill during the upgrade: ${started.kind}\n`);
} else if (mode === 'read') {
  const reader = openBusyReader(dataPath);

  process.on('SIGTERM', () => {
    reader.release();
    process.exit(0);
  });

  process.stdout.write('reading\n');

  setInterval(() => {
    void reader;
  }, 60_000);
} else {
  const opened = await openSqliteStore(dataPath, deps);

  const key = openNixieKeyRing(rootKeyPath);

  if (opened.kind !== 'opened' || key.kind !== 'opened') {
    throw new Error(`the store or root key did not open: ${opened.kind}, ${key.kind}`);
  }

  const inner = opened.store;
  const armed = { isForgetSent: false };

  // Start's own scrub runs; the first scrub after the forget is the crash point.
  const store: Store = {
    ...inner,
    scrub: () => {
      if (!armed.isForgetSent) {
        return inner.scrub();
      }

      process.stdout.write('scrub-reached\n');
      process.kill(process.pid, 'SIGKILL');

      return new Promise(() => {});
    },
  };

  const started = await openNixieHost(store, { keyRing: key.keyRing }, config, deps);

  if (started.kind !== 'started') {
    throw new Error(`the host did not start: ${started.reason}`);
  }

  armed.isForgetSent = true;

  const forgotten = await started.nixie.you.act('kernel.forget', {
    subject: { type: 'rules.rule', id: ruleID },
  });

  process.stdout.write(`no scrub after the forget: ${JSON.stringify(forgotten)}\n`);
}
