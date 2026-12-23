import { expect, onTestFinished, test } from 'bun:test';
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { KEY_TABLES } from '@heynixie/events';
import type { OwnerSchema, Store } from '@heynixie/storage';
import { COPY_FILES, restoreStoreCopy } from '@heynixie/store-sqlite';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { writeInstalledStore } from '../test-utils/write-installed-store.ts';
import { openCopiedHost } from './open-copied-host.ts';
import { openNixieStore } from './open-nixie-store.ts';
import { startNixieHost } from './start-nixie-host.ts';
import { systemIDs } from './system-ids.ts';

async function setupTest() {
  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  const root = mkdtempSync(join(tmpdir(), 'nixie-copied-'));

  stack.defer(() => {
    rmSync(root, { recursive: true, force: true });
  });

  mkdirSync(join(root, 'live'));

  await writeInstalledStore(join(root, 'live'));

  const buildConfig = (folder: string, file = 'nixie.db') => ({
    dataPath: join(root, folder, file),
    rootKeyPath: join(root, folder, 'root.key'),
    zone: 'UTC',
  });

  const deps = {
    clock: systemClock,
    ids: systemIDs,
    onCommitHookError: (error: unknown) => {
      throw error;
    },
  };

  const startNixie = async (folder: string, file?: string) => {
    const started = await startNixieHost(buildConfig(folder, file), deps);

    invariant(started.kind === 'started', 'the host did not start');

    stack.defer(async () => {
      await started.nixie.stop({ graceMs: 0 });
    });

    return started.nixie;
  };

  const readUpgradeCopies = (folder: string) =>
    readdirSync(join(root, folder))
      .filter((name) => name.startsWith('nixie.db.schema-'))
      .map((name) => ({ name, files: readdirSync(join(root, folder, name)).toSorted() }));

  return {
    // Copies the folder of the live nixie, as it is now, into the folder named cut.
    copyLive: () => {
      cpSync(join(root, 'live'), join(root, 'cut'), { recursive: true });
    },

    writeRuleAndStop: async (folder: string, name: string) => {
      const nixie = await startNixie(folder);

      const written = await nixie.you.act('rules.change', {
        kind: 'write',
        body: { name, ruling: 'allow', effects: ['devices.issue-code'] },
      });

      invariant(written.kind === 'done', `the rule write ended ${written.kind}`);

      await nixie.stop({ graceMs: 0 });
    },

    // Starts a release with one more migration, and calls onTableMade inside its real run.
    startUpgraded: async (folder: string, onTableMade: () => void) => {
      const added: OwnerSchema = {
        name: 'shed',
        migrations: [
          {
            name: 'create-rows',
            up: async (db) => {
              await db.schema.createTable('shed_rows').addColumn('id', 'text').execute();

              // The store first tries a migration on an empty database, which lists no table.
              const tables = await db.introspection.getTables();

              if (tables.some((table) => table.name === 'shed_rows')) {
                onTableMade();
              }
            },
          },
        ],
      };

      const config = buildConfig(folder);

      const opened = await openNixieStore(config, deps);

      invariant(opened.kind === 'opened', 'the installed store did not open');

      const inner = opened.store;

      const store: Store = {
        ...inner,
        readMigrations: (owners) => inner.readMigrations([...owners, added]),
        runMigrations: (owners, atMs) => inner.runMigrations([...owners, added], atMs),
      };

      const started = await openCopiedHost(
        store,
        opened.keyRing,
        { ...config, webDir: null },
        deps,
      );

      if (started.kind === 'started') {
        stack.defer(async () => {
          await started.nixie.stop({ graceMs: 0 });
        });
      }

      return started;
    },

    readUpgradeCopies,

    // Makes each upgrade copy's folder refuse changes until the test ends, so no file can leave it.
    lockUpgradeCopies: (folder: string) => {
      for (const copy of readUpgradeCopies(folder)) {
        const path = join(root, folder, copy.name);

        chmodSync(path, 0o500);

        stack.defer(() => {
          chmodSync(path, 0o700);
        });
      }
    },

    // Starts nixie, and returns how the start ended with each worker failure it reported.
    startReporting: async (folder: string) => {
      const failures: { readonly worker: string; readonly reason: string }[] = [];

      const started = await startNixieHost(buildConfig(folder), {
        ...deps,
        onWorkerFailure: (failure) => {
          failures.push(failure);
        },
      });

      if (started.kind === 'started') {
        stack.defer(async () => {
          await started.nixie.stop({ graceMs: 0 });
        });
      }

      return { kind: started.kind, failures };
    },

    // Restores an upgrade copy with its own keys, and lists the rules it holds.
    readRestoredRules: async (folder: string, copy: string) => {
      const restored = await restoreStoreCopy({
        dataPath: join(root, folder, copy, COPY_FILES.data),
        apartPath: join(root, folder, copy, COPY_FILES.apart),
        apart: KEY_TABLES,
        storePath: join(root, folder, 'restored.db'),
        lineID: crypto.randomUUID(),
      });

      invariant(restored.kind === 'joined', `the copy did not restore: ${restored.kind}`);

      const nixie = await startNixie(folder, 'restored.db');
      const listed = await nixie.you.act('rules.list', {});

      invariant(listed.kind === 'done', `the rule list ended ${listed.kind}`);

      return listed.value.map((rule) => rule.body?.name);
    },
  };
}

test('it keeps the copy whole, with its keys, when an upgrade is cut inside a migration, and the next good start takes the keys out', async () => {
  const ctx = await setupTest();

  await ctx.writeRuleAndStop('live', 'moss-gate-2291');

  // The folder as a kill at this moment leaves it. The refused start tidies its own folder after
  // the throw, so the test goes on with this copy.
  const refused = await ctx.startUpgraded('live', () => {
    ctx.copyLive();
    throw new Error('cut inside the migration');
  });

  const [copy, ...others] = ctx.readUpgradeCopies('cut');

  invariant(copy !== undefined, 'the cut upgrade left no copy');

  const rules = await ctx.readRestoredRules('cut', copy.name);
  const next = await ctx.startUpgraded('cut', () => {});

  expect({
    refused,
    files: copy.files,
    others,
    rules,
    next: next.kind,
    after: ctx.readUpgradeCopies('cut'),
  }).toStrictEqual({
    refused: {
      kind: 'refused',
      reason: 'migrate',
      detail: expect.stringContaining('cut inside the migration'),
    },
    files: ['keys.db', 'nixie.db'],
    others: [],
    rules: expect.toIncludeAllMembers(['moss-gate-2291']),
    next: 'started',
    after: [{ name: copy.name, files: ['nixie.db'] }],
  });
});

test('it starts and reports the upgrade when the keys cannot be taken out of the copy', async () => {
  const ctx = await setupTest();

  await ctx.startUpgraded('live', () => {
    throw new Error('cut inside the migration');
  });

  ctx.lockUpgradeCopies('live');

  const started = await ctx.startReporting('live');

  expect({ started, copies: ctx.readUpgradeCopies('live') }).toStrictEqual({
    started: {
      kind: 'started',
      failures: [
        {
          worker: 'kernel.upgrade',
          reason: expect.stringMatching(/^the upgrade did not end: .*keys\.db/u),
        },
      ],
    },
    copies: [
      {
        name: expect.stringMatching(/^nixie\.db\.schema-\d+$/u),
        files: ['keys.db', 'nixie.db'],
      },
    ],
  });
});
