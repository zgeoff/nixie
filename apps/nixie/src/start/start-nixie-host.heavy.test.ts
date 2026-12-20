import { expect, onTestFinished, test } from 'bun:test';
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { KEY_TABLES } from '@heynixie/events';
import { listOwnerSchemas } from '@heynixie/kernel';
import { buildOwner } from '@heynixie/storage';
import type { OwnerSchema } from '@heynixie/storage';
import { COPY_FILES, openSqliteStore, restoreStoreCopy } from '@heynixie/store-sqlite';
import { systemClock } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { installNixieHost } from './install-nixie-host.ts';
import type { NixieHost } from './open-nixie-host.ts';
import { startNixieHost, startNixieHostAt } from './start-nixie-host.ts';
import { systemIDs } from './system-ids.ts';

async function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-heavy-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const config = {
    dataPath: join(folder, 'nixie.db'),
    rootKeyPath: join(folder, 'root.key'),
    zone: 'UTC',
  };

  const deps = {
    clock: systemClock,
    ids: systemIDs,
    onCommitHookError: (error: unknown) => {
      throw error;
    },
  };

  writeFileSync(config.rootKeyPath, crypto.getRandomValues(new Uint8Array(32)));

  const installed = await installNixieHost(config, deps);

  invariant(installed.kind === 'installed', 'the store did not install');

  const childPath = join(import.meta.dir, 'test-utils', 'run-start-child.ts');
  const interruptedPath = join(folder, 'interrupted.db');

  // Runs nixie as its own process, with none of this process's environment, from the temp folder.
  const spawnChild = (args: readonly string[]) => {
    const child = Bun.spawn([process.execPath, childPath, ...args], {
      cwd: folder,
      env: { HOME: folder },
      stdout: 'pipe',
      stderr: 'inherit',
    });

    onTestFinished(async () => {
      child.kill('SIGKILL');

      await child.exited;
    });

    return child;
  };

  const start = async () => {
    const started = await startNixieHost(config, deps);

    if (started.kind === 'started') {
      onTestFinished(() => started.nixie.stop());
    }

    return started;
  };

  const startRunning = async () => {
    const started = await start();

    invariant(started.kind === 'started', 'the host did not start');

    return started.nixie;
  };

  const readStoreBytes = () =>
    readdirSync(folder)
      .filter((name) => name.startsWith('nixie.db'))
      .map((name) => readFileSync(join(folder, name)).toString('latin1'))
      .join('');

  const readRuleEvent = async (ruleID: string) => {
    const opened = await openSqliteStore(config.dataPath, deps);

    invariant(opened.kind === 'opened', 'the store did not open');

    const schema = listOwnerSchemas([]).find((owner) => owner.name === 'events');

    invariant(schema !== undefined, 'the event log has an owner schema');

    const events = buildOwner<EventRows>(schema.name, schema.migrations);

    const row = await opened.store.withReadTransaction((tx) =>
      events
        .toTables(tx)
        .selectFrom('events_log')
        .select(['erased', 'payload'])
        .where('subject_type', '=', 'rules.rule')
        .where('subject_id', '=', ruleID)
        .executeTakeFirstOrThrow(),
    );

    await opened.store.close();

    return row;
  };

  return {
    start,
    startRunning,
    readStoreBytes,

    // Waits for the scrub retry that a reader blocks to record its failure, the only event the
    // running host appends after a forget.
    waitForBlockedScrub: (nixie: NixieHost, afterSeq: number) =>
      waitFor(
        async () => {
          const headSeq = await nixie.host.readHeadSeq();

          invariant(headSeq > afterSeq, 'no scrub failure was recorded');

          return headSeq;
        },
        { label: 'the record of the scrub the reader blocks' },
      ),

    // Starts while the upgrade copy's folder refuses changes, so its keys can't come out, lists the
    // rules through the running host, and stops it. The folder opens again after.
    startWithLockedCopy: async () => {
      const name = readdirSync(folder).find((entry) => entry.startsWith('nixie.db.schema-'));

      invariant(name !== undefined, 'no upgrade copy sits beside the store');

      const copy = join(folder, name);

      chmodSync(copy, 0o500);

      // The temp folder's removal may run first, and it removes nothing under a locked folder.
      onTestFinished(() => {
        if (existsSync(copy)) {
          chmodSync(copy, 0o700);
        }
      });

      const failures: { readonly worker: string; readonly reason: string }[] = [];

      const started = await startNixieHost(config, {
        ...deps,
        onWorkerFailure: (failure) => {
          failures.push(failure);
        },
      });

      invariant(started.kind === 'started', 'the host did not start');
      onTestFinished(() => started.nixie.stop());

      const listed = await started.nixie.you.act('rules.list', {});

      await started.nixie.stop();

      chmodSync(copy, 0o700);

      return { listed: listed.kind, failures };
    },

    // Writes a rule as you on a host that then stops, and returns the rule's ID.
    writeRuleAndStop: async (name: string) => {
      const nixie = await startRunning();

      const written = await nixie.you.act('rules.change', {
        kind: 'write',
        body: { name, ruling: 'allow', effects: ['devices.issue-code'] },
      });

      invariant(written.kind === 'done', 'no rule written');

      const [rule] = written.sources ?? [];

      invariant(rule !== undefined, 'the written rule names no source');

      await nixie.stop();

      return rule.id;
    },

    // Reads the sealed payload of the rule's written event, as bytes to look for in the store files.
    readSealedPayload: async (ruleID: string) => {
      const event = await readRuleEvent(ruleID);

      invariant(event.payload !== null, 'the written event has no sealed payload');

      return Buffer.from(event.payload).toString('latin1');
    },

    // Reads whether the store records the rule's written event as erased. Opening the store may
    // checkpoint it, so read the store files before this.
    readForgetState: async (ruleID: string) => {
      const event = await readRuleEvent(ruleID);

      return { isErased: event.erased === 1, hasPayload: event.payload !== null };
    },

    // Forgets the rule in a child that kills itself at the kernel's first scrub after the forget,
    // before that scrub runs.
    forgetThenCrash: async (ruleID: string) => {
      const child = spawnChild(['forget-then-die', config.dataPath, config.rootKeyPath, ruleID]);

      const output = await new Response(child.stdout).text();

      await child.exited;

      return { signal: child.signalCode, output };
    },

    // Installs a second store in a child that kills itself once the first starter rule commits.
    installThenCrash: async () => {
      const child = spawnChild(['install-then-die', interruptedPath, config.rootKeyPath]);

      const output = await new Response(child.stdout).text();

      await child.exited;

      return { signal: child.signalCode, output };
    },

    startInterrupted: () => startNixieHost({ ...config, dataPath: interruptedPath }, deps),

    // Starts a release with one more migration in a child that kills itself inside it.
    upgradeThenCrash: async () => {
      const child = spawnChild(['upgrade-then-die', config.dataPath, config.rootKeyPath]);

      const output = await new Response(child.stdout).text();

      await child.exited;

      return { signal: child.signalCode, output };
    },

    // The copy beside the store that an upgrade took, and the files in it.
    readUpgradeCopy: () => {
      const name = readdirSync(folder).find((entry) => entry.startsWith('nixie.db.schema-'));

      invariant(name !== undefined, 'no upgrade copy sits beside the store');

      return { name, files: readdirSync(join(folder, name)).toSorted() };
    },

    // Starts the release with one more migration, the one the child dies inside, and lets it run.
    startUpgraded: async () => {
      const added: OwnerSchema = {
        name: 'shed',
        migrations: [
          {
            name: 'create-rows',
            up: (db) => db.schema.createTable('shed_rows').addColumn('id', 'text').execute(),
          },
        ],
      };

      const started = await startNixieHostAt(config, deps, {
        wrap: (inner) => ({
          ...inner,
          readMigrations: (owners) => inner.readMigrations([...owners, added]),
          runMigrations: (owners, atMs) => inner.runMigrations([...owners, added], atMs),
        }),
      });

      if (started.kind === 'started') {
        onTestFinished(() => started.nixie.stop());
      }

      return started;
    },

    // Restores the upgrade copy with its own keys, starts it, and reads the rules it holds.
    restoreUpgradeCopy: async (name: string) => {
      const storePath = join(folder, 'restored.db');

      const restored = await restoreStoreCopy({
        dataPath: join(folder, name, COPY_FILES.data),
        apartPath: join(folder, name, COPY_FILES.apart),
        apart: KEY_TABLES,
        storePath,
        lineID: crypto.randomUUID(),
      });

      invariant(restored.kind === 'joined', `the copy did not restore: ${restored.kind}`);

      const started = await startNixieHost({ ...config, dataPath: storePath }, deps);

      invariant(started.kind === 'started', 'the restored copy did not start');
      onTestFinished(() => started.nixie.stop());

      const listed = await started.nixie.you.act('rules.list', {});

      invariant(listed.kind === 'done', `the rule list ended ${listed.kind}`);

      return listed.value.map((rule) => rule.body?.name);
    },

    // Starts nixie in a child and resolves with its first line once it holds the store.
    holdStoreInChild: async () => {
      const child = spawnChild(['hold', config.dataPath, config.rootKeyPath]);

      const firstRead = await child.stdout.getReader().read();

      return { child, firstLine: new TextDecoder().decode(firstRead.value) };
    },

    // Holds a read on the store from another process, as a backup or inspection tool would, until
    // release ends that process's read.
    openReader: async () => {
      const child = spawnChild(['read', config.dataPath]);

      const firstRead = await child.stdout.getReader().read();

      invariant(
        new TextDecoder().decode(firstRead.value) === 'reading\n',
        'the reader process did not open the store',
      );

      return {
        release: async () => {
          child.kill('SIGTERM');

          await child.exited;
        },
      };
    },
  };
}

interface EventRows {
  events_log: {
    subject_type: string;
    subject_id: string;
    erased: number;
    payload: Uint8Array | null;
  };
}

test('it leaves the forgotten sealed bytes on disk after a crash between the forget and any scrub', async () => {
  const ctx = await setupTest();
  const ruleID = await ctx.writeRuleAndStop('otter-copper-2290');
  const sealed = await ctx.readSealedPayload(ruleID);
  const crashed = await ctx.forgetThenCrash(ruleID);

  const holdsSealed = ctx.readStoreBytes().includes(sealed);

  const forget = await ctx.readForgetState(ruleID);

  expect({ ...crashed, holdsSealed, forget }).toStrictEqual({
    signal: 'SIGKILL',
    output: 'scrub-reached\n',
    holdsSealed: true,
    forget: { isErased: true, hasPayload: false },
  });
});

test('it clears the forgotten sealed bytes at the next start after a crash between the forget and any scrub', async () => {
  const ctx = await setupTest();
  const ruleID = await ctx.writeRuleAndStop('otter-copper-2290');
  const sealed = await ctx.readSealedPayload(ruleID);
  const crashed = await ctx.forgetThenCrash(ruleID);

  invariant(crashed.output === 'scrub-reached\n', 'the child did not crash at the scrub');
  invariant(ctx.readStoreBytes().includes(sealed), 'the crash left no sealed bytes to clear');

  await ctx.startRunning();

  expect(ctx.readStoreBytes().includes(sealed)).toBe(false);
});

test('it refuses a second start while another process holds the store', async () => {
  const ctx = await setupTest();
  const holder = await ctx.holdStoreInChild();
  const started = await ctx.start();

  expect({ holder: holder.firstLine, started }).toStrictEqual({
    holder: 'ready\n',
    started: { kind: 'refused', reason: 'store-locked', detail: expect.any(String) },
  });
});

test('it refuses a second start while the process holding the store is frozen', async () => {
  const ctx = await setupTest();
  const holder = await ctx.holdStoreInChild();

  holder.child.kill('SIGSTOP');

  onTestFinished(() => {
    holder.child.kill('SIGCONT');
  });

  const started = await ctx.start();

  expect({ holder: holder.firstLine, started }).toStrictEqual({
    holder: 'ready\n',
    started: { kind: 'refused', reason: 'store-locked', detail: expect.any(String) },
  });
});

test('it starts and serves on a store whose holding process was killed', async () => {
  const ctx = await setupTest();
  const holder = await ctx.holdStoreInChild();
  const whileHeld = await ctx.start();

  invariant(holder.firstLine === 'ready\n', 'the child never held the store');
  invariant(whileHeld.kind === 'refused', 'the store was not held');

  holder.child.kill('SIGKILL');

  await holder.child.exited;

  const nixie = await ctx.startRunning();
  const questions = await nixie.you.act('kernel.questions', { state: 'open' });

  expect(questions).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: [],
    sources: [],
  });
});

test('it keeps the forgotten bytes and reports the scrub at stop while a reader blocks it', async () => {
  const ctx = await setupTest();
  const ruleID = await ctx.writeRuleAndStop('lichen-anchor-5308');
  const sealed = await ctx.readSealedPayload(ruleID);
  const nixie = await ctx.startRunning();

  await ctx.openReader();
  await nixie.you.act('kernel.forget', { subject: { type: 'rules.rule', id: ruleID } });

  const report = await nixie.stop();

  const holdsSealed = ctx.readStoreBytes().includes(sealed);

  const forget = await ctx.readForgetState(ruleID);

  expect({ holdsSealed, report, forget }).toStrictEqual({
    holdsSealed: true,
    report: { abandoned: [], errors: [expect.stringContaining('scrub:')] },
    forget: { isErased: true, hasPayload: false },
  });
});

test('it clears the forgotten bytes on its own once the blocking reader ends, while nixie keeps running', async () => {
  const ctx = await setupTest();
  const ruleID = await ctx.writeRuleAndStop('lichen-anchor-5308');
  const sealed = await ctx.readSealedPayload(ruleID);
  const nixie = await ctx.startRunning();
  const reader = await ctx.openReader();

  await nixie.you.act('kernel.forget', { subject: { type: 'rules.rule', id: ruleID } });

  const afterForgetSeq = await nixie.host.readHeadSeq();

  await ctx.waitForBlockedScrub(nixie, afterForgetSeq);

  invariant(ctx.readStoreBytes().includes(sealed), 'the reader did not keep the sealed bytes');

  await reader.release();

  const cleared = await waitFor(
    () => {
      invariant(!ctx.readStoreBytes().includes(sealed), 'the forgotten bytes are still on disk');

      return true;
    },
    { label: 'the scrub after the reader ends' },
  );

  expect(cleared).toBe(true);
});

test('it keeps the copy whole, with its keys, when an upgrade is killed inside a migration', async () => {
  const ctx = await setupTest();

  await ctx.writeRuleAndStop('moss-gate-2291');

  const crashed = await ctx.upgradeThenCrash();

  const copy = ctx.readUpgradeCopy();

  const names = await ctx.restoreUpgradeCopy(copy.name);
  const next = await ctx.startUpgraded();

  const after = ctx.readUpgradeCopy();

  expect({ crashed, files: copy.files, names, next: next.kind, after }).toStrictEqual({
    crashed: { signal: 'SIGKILL', output: 'migrating\n' },
    files: ['keys.db', 'nixie.db'],
    names: expect.arrayContaining(['moss-gate-2291']),
    next: 'started',
    after: { name: copy.name, files: ['nixie.db'] },
  });
});

test('it takes the keys out of a killed upgrade copy at the next good start, which upgrades nothing', async () => {
  const ctx = await setupTest();

  await ctx.upgradeThenCrash();

  const next = await ctx.start();

  expect({ next: next.kind, copy: ctx.readUpgradeCopy().files }).toStrictEqual({
    next: 'started',
    copy: ['nixie.db'],
  });
});

test('it never lets a forget made right after a good start that upgrades nothing land in a copy that still holds keys', async () => {
  const ctx = await setupTest();
  const ruleID = await ctx.writeRuleAndStop('moss-gate-2291');

  await ctx.upgradeThenCrash();

  const nixie = await ctx.startRunning();

  const atStart = ctx.readUpgradeCopy().files;

  const forgotten = await nixie.you.act('kernel.forget', {
    subject: { type: 'rules.rule', id: ruleID },
  });

  expect({ atStart, forgotten: forgotten.kind, copy: ctx.readUpgradeCopy().files }).toStrictEqual({
    atStart: ['nixie.db'],
    forgotten: 'done',
    copy: ['nixie.db'],
  });
});

test('it reports a start that cannot take the keys out of the copy, runs on, and the next good start takes them out', async () => {
  const ctx = await setupTest();

  await ctx.upgradeThenCrash();

  const locked = await ctx.startWithLockedCopy();

  const kept = ctx.readUpgradeCopy().files;

  const next = await ctx.start();

  expect({ locked, kept, next: next.kind, copy: ctx.readUpgradeCopy().files }).toStrictEqual({
    locked: {
      listed: 'done',
      failures: [
        { worker: 'kernel.upgrade', reason: expect.stringContaining('the upgrade did not end') },
      ],
    },
    kept: ['keys.db', 'nixie.db'],
    next: 'started',
    copy: ['nixie.db'],
  });
});

test('it refuses to start a store whose install was killed while it wrote the starter rules', async () => {
  const ctx = await setupTest();
  const crashed = await ctx.installThenCrash();
  const started = await ctx.startInterrupted();

  expect({ crashed, started }).toStrictEqual({
    crashed: { signal: 'SIGKILL', output: 'seeded-one\n' },
    started: {
      kind: 'refused',
      reason: 'staged',
      detail:
        'an install or import staged this store and never finished; move the file aside, then run the install or import again',
    },
  });
});
