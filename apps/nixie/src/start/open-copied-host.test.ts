import { expect, onTestFinished, test } from 'bun:test';
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { KEY_TABLES } from '@heynixie/events';
import type { LogFields } from '@heynixie/kernel';
import type { OwnerSchema, Store } from '@heynixie/storage';
import {
  COPY_FILES,
  openInstalledStore,
  restoreBackup,
  restoreStoreCopy,
  writeBackup,
} from '@heynixie/store-sqlite';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { writeInstalledStore } from '../test-utils/write-installed-store.ts';
import { openCopiedHost } from './open-copied-host.ts';
import { startNixieHost } from './start-nixie-host.ts';
import { systemIDs } from './system-ids.ts';
import { signInDevice } from './test-utils/sign-in-device.ts';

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
    homeZone: 'UTC',
  });

  const deps = {
    clock: systemClock,
    ids: systemIDs,
    log: throwHookFailure,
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
    startNixie,

    // Backs up the store of the stopped nixie into the folder named saved.
    backUp: async (folder: string) => {
      const config = buildConfig(folder);

      const opened = await openInstalledStore(config, deps);

      invariant(opened.kind === 'opened', 'the installed store did not open');

      try {
        await writeBackup(opened.store, {
          folder: join(root, 'saved'),
          dataPath: config.dataPath,
          filesDir: null,
          backupDir: null,
          rootKeyPath: config.rootKeyPath,
          clock: deps.clock,
          ids: deps.ids,
        });
      } finally {
        await opened.store.close();
      }
    },

    // Restores a backup, or an upgrade copy, by its path in the test's folder.
    restore: (from: string, folder: string) =>
      restoreBackup({
        from: join(root, from),
        dataPath: buildConfig(folder).dataPath,
        filesDir: null,
        backupDir: null,
        rootKeyPath: buildConfig(folder).rootKeyPath,
        isConfirmed: true,
        warn: () => {},
        log: deps.log,
        clock: deps.clock,
        ids: deps.ids,
      }),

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

      const opened = await openInstalledStore(config, deps);

      invariant(opened.kind === 'opened', 'the installed store did not open');

      const inner = opened.store;

      const store: Store = {
        ...inner,
        readMigrations: (owners) => inner.readMigrations([...owners, added]),
        runMigrations: (owners, atMs) => inner.runMigrations([...owners, added], atMs),
      };

      const started = await openCopiedHost(
        { ...opened, store },
        { ...config, webDir: null, filesDir: null },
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

    // Starts nixie, and returns how the start ended with each line of its log.
    startReporting: async (folder: string) => {
      const lines: LogFields[] = [];

      const started = await startNixieHost(buildConfig(folder), {
        ...deps,
        log: (event, fields) => {
          lines.push({ event, ...fields });
        },
      });

      if (started.kind === 'started') {
        stack.defer(async () => {
          await started.nixie.stop({ graceMs: 0 });
        });
      }

      return { kind: started.kind, lines };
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
      lines: [{ event: 'kernel.upgrade_end_failed', error: 'Error', code: 'EACCES' }],
    },
    copies: [
      {
        name: expect.stringMatching(/^nixie\.db\.schema-\d+$/u),
        files: ['keys.db', 'nixie.db'],
      },
    ],
  });
});

test('it ends every session and code of the backup before it answers, and a host code signs in again', async () => {
  const ctx = await setupTest();
  const backedUp = await ctx.startNixie('live');
  const kept = await signInDevice(backedUp, 'kitchen tablet');
  const signedOut = await signInDevice(backedUp, 'lost phone');
  const issued = await backedUp.hostCommands.act('devices.issue-operator-code', {});

  invariant(issued.kind === 'done', `the code ended ${issued.kind}`);

  await backedUp.stop({ graceMs: 0 });
  await ctx.backUp('live');

  const later = await ctx.startNixie('live');
  const revoked = await later.you.act('devices.revoke', { sessionID: signedOut.sessionID });

  invariant(revoked.kind === 'done', `the sign-out ended ${revoked.kind}`);

  await later.stop({ graceMs: 0 });
  await ctx.restore('saved', 'live');

  const restored = await ctx.startNixie('live');

  const sessions = restored.devices.sessions;

  const keptAfter = await sessions.check(kept.token, { for: 'call' });
  const signedOutAfter = await sessions.check(signedOut.token, { for: 'call' });

  const enrolled = await restored
    .openCapability({ kind: 'signed-out' })
    .actByName('devices.enrol', {
      clientActionID: 'enrol with the code of the backup',
      code: issued.value.code,
      deviceName: 'somebody else',
    });

  const again = await signInDevice(restored, 'new tablet');
  const againAfter = await sessions.check(again.token, { for: 'call' });

  expect({
    keptAfter,
    signedOutAfter,
    enrolled,
    againAfter: againAfter.kind,
  }).toMatchObject({
    keptAfter: { kind: 'refused', sessionID: kept.sessionID },
    signedOutAfter: { kind: 'refused', sessionID: signedOut.sessionID },
    enrolled: { kind: 'done', value: { kind: 'invalid-code' } },
    againAfter: 'live',
  });
});

test('it ends the sessions of a store whose rules deny signing every device out', async () => {
  const ctx = await setupTest();
  const backedUp = await ctx.startNixie('live');
  const tablet = await signInDevice(backedUp, 'kitchen tablet');

  const denied = await backedUp.you.act('rules.change', {
    kind: 'write',
    body: { name: 'keep-devices', ruling: 'deny', effects: ['devices.sign-out-all'] },
  });

  invariant(denied.kind === 'done', `the rule write ended ${denied.kind}`);

  await backedUp.stop({ graceMs: 0 });
  await ctx.backUp('live');
  await ctx.restore('saved', 'live');

  const restored = await ctx.startNixie('live');
  const checked = await restored.devices.sessions.check(tablet.token, { for: 'call' });

  expect(checked.kind).toBe('refused');
});

test('it keeps a device that signed in since the restore, at a second start before you resume', async () => {
  const ctx = await setupTest();

  await ctx.backUp('live');
  await ctx.restore('saved', 'live');

  const first = await ctx.startNixie('live');
  const tablet = await signInDevice(first, 'kitchen tablet');

  await first.stop({ graceMs: 0 });

  const second = await ctx.startNixie('live');
  const checked = await second.devices.sessions.check(tablet.token, { for: 'call' });

  expect({ checked: checked.kind, isHeld: second.host.restoredFrom !== null }).toStrictEqual({
    checked: 'live',
    isHeld: true,
  });
});

test('it keeps each agent under its ID and state through a restore, while the start is held', async () => {
  const ctx = await setupTest();
  const backedUp = await ctx.startNixie('live');
  const slate = await backedUp.you.act('agents.create', { name: 'Slate' });
  const rowan = await backedUp.you.act('agents.create', { name: 'Rowan' });
  const flint = await backedUp.you.act('agents.create', { name: 'Flint' });

  invariant(
    slate.kind === 'done' && rowan.kind === 'done' && flint.kind === 'done',
    'the agents are created',
  );

  // one retired and restored, one left retired and one forgotten
  await backedUp.you.act('agents.retire', { agentID: slate.value.agentID });
  await backedUp.you.act('agents.restore', { agentID: slate.value.agentID });
  await backedUp.you.act('agents.retire', { agentID: rowan.value.agentID });
  await backedUp.you.act('agents.forget', { agentID: flint.value.agentID });

  const before = await backedUp.you.act('agents.list', {});
  const actorsBefore = await backedUp.you.act('kernel.actors', {});

  await backedUp.stop({ graceMs: 0 });
  await ctx.backUp('live');
  await ctx.restore('saved', 'live');

  const restored = await ctx.startNixie('live');
  const after = await restored.you.act('agents.list', {});
  const actorsAfter = await restored.you.act('kernel.actors', {});

  invariant(before.kind === 'done' && after.kind === 'done', 'both lists are read');
  invariant(actorsBefore.kind === 'done' && actorsAfter.kind === 'done', 'both actor reads end');

  expect({
    after: after.value,
    actors: actorsAfter.value,
    isHeld: restored.host.restoredFrom !== null,
  }).toStrictEqual({
    after: before.value,
    actors: actorsBefore.value,
    isHeld: true,
  });

  expect(after.value.agents.map((agent) => [agent.name, agent.state])).toStrictEqual([
    ['the assistant', 'active'],
    ['Slate', 'active'],
    ['Rowan', 'retired'],
  ]);
});

test('it ends the sessions again when the same backup is restored a second time', async () => {
  const ctx = await setupTest();
  const backedUp = await ctx.startNixie('live');
  const tablet = await signInDevice(backedUp, 'kitchen tablet');

  await backedUp.stop({ graceMs: 0 });
  await ctx.backUp('live');
  await ctx.restore('saved', 'live');

  const first = await ctx.startNixie('live');

  await first.stop({ graceMs: 0 });
  await ctx.restore('saved', 'live');

  const second = await ctx.startNixie('live');
  const checked = await second.devices.sessions.check(tablet.token, { for: 'call' });

  expect(checked.kind).toBe('refused');
});

test('it ends no session when a failed upgrade is put back, and starts with no hold', async () => {
  const ctx = await setupTest();
  const nixie = await ctx.startNixie('live');
  const tablet = await signInDevice(nixie, 'kitchen tablet');

  await nixie.stop({ graceMs: 0 });

  await ctx.startUpgraded('live', () => {
    throw new Error('cut inside the migration');
  });

  const [copy] = ctx.readUpgradeCopies('live');

  invariant(copy !== undefined, 'the cut upgrade left no copy');

  const putBack = await ctx.restore(join('live', copy.name), 'live');
  const after = await ctx.startNixie('live');
  const checked = await after.devices.sessions.check(tablet.token, { for: 'call' });
  const status = await after.you.act('kernel.status', {});

  expect({
    putBack,
    checked: checked.kind,
    restoredFrom: after.host.restoredFrom,
    status,
  }).toMatchObject({
    putBack: { kind: 'restored', isHeld: false },
    checked: 'live',
    restoredFrom: null,
    status: { kind: 'done', value: { holds: [] } },
  });
});
