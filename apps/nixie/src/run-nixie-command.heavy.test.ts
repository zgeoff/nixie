import { expect, onTestFinished, test } from 'bun:test';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { listOwnerSchemas } from '@heynixie/kernel';
import { buildOwner } from '@heynixie/storage';
import { openSqliteStore } from '@heynixie/store-sqlite';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { runNixieCommand } from './run-nixie-command.ts';
import { createNixieInstallation } from './start/install-nixie-host.ts';
import { openNixieKeyRing } from './start/open-nixie-key-ring.ts';
import { startNixieHost } from './start/start-nixie-host.ts';
import { systemIDs } from './start/system-ids.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-command-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const rootKeyPath = join(folder, 'root.key');

  writeFileSync(rootKeyPath, crypto.getRandomValues(new Uint8Array(32)));

  const dataPath = join(folder, 'nixie.db');
  const env = { NIXIE_DATA_PATH: dataPath, NIXIE_ROOT_KEY_PATH: rootKeyPath };
  const lines: string[] = [];

  // Runs the start's test child as its own process, with none of this process's environment.
  const spawnStartChild = (args: readonly string[]) => {
    const child = Bun.spawn(
      [
        process.execPath,
        join(import.meta.dir, 'start', 'test-utils', 'run-start-child.ts'),
        ...args,
      ],
      { cwd: folder, env: { HOME: folder }, stdout: 'pipe', stderr: 'inherit' },
    );

    onTestFinished(async () => {
      child.kill('SIGKILL');

      await child.exited;
    });

    return child;
  };

  const readRuleEvent = async (ruleID: string) => {
    const opened = await openSqliteStore(dataPath, {
      onCommitHookError: (error) => {
        throw error;
      },
    });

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
    lines,
    run: (argv: readonly string[]) =>
      runNixieCommand({
        argv,
        fetch,
        env,
        print: (line) => {
          lines.push(line);
        },
        stopRequested: Promise.resolve(),
      }),
    socketPath: `${dataPath}.host.sock`,

    // Writes a rule as you on a host that then stops, and returns the rule's ID.
    writeRuleAndStop: async (name: string) => {
      const started = await startNixieHost(
        { dataPath, rootKeyPath, zone: 'UTC' },
        {
          clock: systemClock,
          ids: systemIDs,
          onCommitHookError: (error) => {
            throw error;
          },
        },
      );

      invariant(started.kind === 'started', 'the host did not start');

      const written = await started.nixie.you.act('rules.change', {
        kind: 'write',
        body: { name, ruling: 'allow', effects: ['devices.issue-code'] },
      });

      invariant(written.kind === 'done', 'no rule written');

      const [rule] = written.sources ?? [];

      invariant(rule !== undefined, 'the written rule names no source');

      await started.nixie.stop();

      return rule.id;
    },

    // Forgets the rule in a child that kills itself at the kernel's first scrub after the forget,
    // before that scrub runs.
    forgetThenCrash: async (ruleID: string) => {
      const child = spawnStartChild(['forget-then-die', dataPath, rootKeyPath, ruleID]);

      const output = await new Response(child.stdout).text();

      await child.exited;

      return { signal: child.signalCode, output };
    },

    // Holds a read on the store from another process, as a backup or inspection tool would.
    openReader: async () => {
      const child = spawnStartChild(['read', dataPath]);

      const firstRead = await child.stdout.getReader().read();

      invariant(
        new TextDecoder().decode(firstRead.value) === 'reading\n',
        'the reader process did not open the store',
      );
    },

    readStoreBytes: () =>
      readdirSync(folder)
        .filter((name) => name.startsWith('nixie.db'))
        .map((name) => readFileSync(join(folder, name)).toString('latin1'))
        .join(''),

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

    // Installs the store a release without the timers' last migration would, so the next start
    // upgrades it. An install writes no timer, so it runs without that migration.
    installOneMigrationBehind: async () => {
      const key = openNixieKeyRing(rootKeyPath);

      invariant(key.kind === 'opened', 'the root key did not open');
      writeFileSync(dataPath, '');

      const opened = await openSqliteStore(dataPath, {
        onCommitHookError: (error) => {
          throw error;
        },
      });

      invariant(opened.kind === 'opened', 'the store did not open');

      const inner = opened.store;

      const created = await createNixieInstallation(
        {
          ...inner,
          runMigrations: (owners, atMs) =>
            inner.runMigrations(
              owners.map((owner) =>
                owner.name === 'timers'
                  ? { ...owner, migrations: owner.migrations.slice(0, -1) }
                  : owner,
              ),
              atMs,
            ),
        },
        key.keyRing,
        { zone: 'UTC', clock: systemClock, ids: systemIDs },
        () => [],
      );

      invariant(created.kind === 'created', `the store did not install: ${created.kind}`);
    },

    // The folders beside the store that hold an upgrade copy, and the files in each.
    readUpgradeCopies: () =>
      readdirSync(folder)
        .filter((name) => name.startsWith('nixie.db.schema-'))
        .map((name) => ({ name, files: readdirSync(join(folder, name)).toSorted() })),

    // Forgets the rule as you, on a host that then stops.
    forgetRuleAndStop: async (ruleID: string) => {
      const started = await startNixieHost(
        { dataPath, rootKeyPath, zone: 'UTC' },
        {
          clock: systemClock,
          ids: systemIDs,
          onCommitHookError: (error) => {
            throw error;
          },
        },
      );

      invariant(started.kind === 'started', 'the host did not start');

      const forgotten = await started.nixie.you.act('kernel.forget', {
        subject: { type: 'rules.rule', id: ruleID },
      });

      invariant(forgotten.kind === 'done', `the forget ended ${forgotten.kind}`);

      await started.nixie.stop();
    },

    // The reason of each hold on a host that starts on the store, then stops.
    readHoldsAndStop: async () => {
      const started = await startNixieHost(
        { dataPath, rootKeyPath, zone: 'UTC' },
        {
          clock: systemClock,
          ids: systemIDs,
          onCommitHookError: (error) => {
            throw error;
          },
        },
      );

      invariant(started.kind === 'started', 'the host did not start');

      const status = await started.nixie.you.act('kernel.status', {});

      await started.nixie.stop();

      invariant(status.kind === 'done', `the status read ended ${status.kind}`);

      return status.value.holds.map((hold) => hold.reason).toSorted();
    },

    // The permission bits of a backup's folder and of each file in it.
    readBackupModes: (name: string) => {
      const backup = join(folder, name);

      return [backup, join(backup, 'nixie.db'), join(backup, 'keys.db')].map((path) =>
        (statSync(path).mode & 0o777).toString(8),
      );
    },

    // Runs the command as its own process, under a umask that lets others read what it makes.
    runMainUnderLooseUmask: async (argv: readonly string[]) => {
      const child = Bun.spawn(
        [
          'sh',
          '-c',
          'umask 022 && exec "$0" "$@"',
          'bun',
          join(import.meta.dir, 'main.ts'),
          ...argv,
        ],
        { env: { ...process.env, ...env }, stdout: 'pipe', timeout: 4000 },
      );

      const output = await new Response(child.stdout).text();

      return { code: await child.exited, output };
    },

    runMain: (argv: readonly string[]) =>
      Bun.spawn(['bun', join(import.meta.dir, 'main.ts'), ...argv], {
        env: { ...process.env, ...env },
        stdout: 'pipe',
        timeout: 4000,
      }),
  };
}

test('it starts an installed store, stops on SIGTERM and exits 0', async () => {
  const ctx = setupTest();

  await ctx.run(['install']);

  const child = ctx.runMain(['start']);
  const reader = child.stdout.getReader();

  const first = await reader.read();

  child.kill('SIGTERM');

  const code = await child.exited;

  const rest = await new Response(
    new ReadableStream({
      pull: async (controller) => {
        const chunk = await reader.read();

        if (chunk.done) {
          controller.close();

          return;
        }

        controller.enqueue(chunk.value);
      },
    }),
  ).text();

  expect({ code, output: new TextDecoder().decode(first.value) + rest }).toStrictEqual({
    code: 0,
    output: expect.stringMatching(/^running .*nixie\.db\nstopped\n$/u),
  });
});

test('it restores a backup with the newer keys, so a rule you forgot after the backup stays forgotten, and starts held', async () => {
  const ctx = setupTest();

  await ctx.run(['install']);

  const forgotten = await ctx.writeRuleAndStop('moss-gate-2291');
  const kept = await ctx.writeRuleAndStop('fern-path-8814');

  const saved = join(ctx.socketPath, '..', 'saved');

  await ctx.run(['backup', '--to', saved]);
  await ctx.forgetRuleAndStop(forgotten);

  const code = await ctx.run(['restore', '--from', saved, '--yes']);
  const holds = await ctx.readHoldsAndStop();

  const states = [await ctx.readForgetState(forgotten), await ctx.readForgetState(kept)];

  expect({ code, line: ctx.lines.at(-1), states, holds }).toStrictEqual({
    code: 0,
    line: expect.stringMatching(/^restored .*nixie\.db from .*saved; nixie starts held/u),
    states: [
      { isErased: true, hasPayload: false },
      { isErased: false, hasPayload: true },
    ],
    holds: ['kernel.restored'],
  });
});

test('it lets only the store user open a backup that the command writes under a loose umask', async () => {
  const ctx = setupTest();

  await ctx.run(['install']);

  const saved = join(ctx.socketPath, '..', 'saved');

  const backedUp = await ctx.runMainUnderLooseUmask(['backup', '--to', saved]);

  expect({ code: backedUp.code, modes: ctx.readBackupModes('saved') }).toStrictEqual({
    code: 0,
    modes: ['700', '600', '600'],
  });
});

test('it copies a store it upgrades beside the data file, and takes the keys out once the start is good', async () => {
  const ctx = setupTest();

  await ctx.installOneMigrationBehind();

  const code = await ctx.run(['start']);

  expect({ code, lines: ctx.lines, copies: ctx.readUpgradeCopies() }).toStrictEqual({
    code: 0,
    lines: [expect.stringMatching(/^running /u), 'stopped'],
    copies: [{ name: expect.stringMatching(/^nixie\.db\.schema-\d+$/u), files: ['nixie.db'] }],
  });
});

test('it prints an operator code from a running nixie process, and refuses once that process stops', async () => {
  const ctx = setupTest();

  await ctx.run(['install']);

  const host = ctx.runMain(['start']);

  await host.stdout.getReader().read();

  const asked = ctx.runMain(['enrol-code']);

  const askedCode = await asked.exited;

  const askedText = await new Response(asked.stdout).text();

  host.kill('SIGTERM');

  const hostCode = await host.exited;

  const late = ctx.runMain(['enrol-code']);

  const lateCode = await late.exited;

  const lateText = await new Response(late.stdout).text();

  expect({ askedCode, askedText, hostCode, lateCode, lateText }).toStrictEqual({
    askedCode: 0,
    askedText: expect.stringMatching(/^enrolment code \S+, works once until \d{4}-/u),
    hostCode: 0,
    lateCode: 1,
    lateText: expect.stringMatching(/^refused not-running: no nixie answers at /u),
  });
});

test('it refuses an operator code as not-running when a crashed nixie left its socket behind', async () => {
  const ctx = setupTest();

  const listener = Bun.spawn(
    [
      'bun',
      '-e',
      'Bun.listen({ unix: process.argv[1], socket: { data() {} } }); console.log("ready"); setInterval(() => {}, 1000);',
      ctx.socketPath,
    ],
    { stdout: 'pipe' },
  );

  await listener.stdout.getReader().read();

  listener.kill('SIGKILL');

  await listener.exited;

  const isLeft = existsSync(ctx.socketPath);

  const code = await ctx.run(['enrol-code']);

  expect({ isLeft, code, lines: ctx.lines }).toStrictEqual({
    isLeft: true,
    code: 1,
    lines: [
      expect.stringMatching(
        /^refused not-running: no nixie answers at .*host\.sock; run nixie start first$/u,
      ),
    ],
  });
});

test('it backs up the store itself when a crashed nixie left its socket behind', async () => {
  const ctx = setupTest();

  await ctx.run(['install']);

  const listener = Bun.spawn(
    [
      'bun',
      '-e',
      'Bun.listen({ unix: process.argv[1], socket: { data() {} } }); console.log("ready"); setInterval(() => {}, 1000);',
      ctx.socketPath,
    ],
    { stdout: 'pipe' },
  );

  await listener.stdout.getReader().read();

  listener.kill('SIGKILL');

  await listener.exited;

  const isLeft = existsSync(ctx.socketPath);

  const code = await ctx.run(['backup', '--to', join(ctx.socketPath, '..', 'saved')]);

  expect({ isLeft, code, line: ctx.lines.at(-2) }).toStrictEqual({
    isLeft: true,
    code: 0,
    line: expect.stringMatching(/^backed up .*nixie\.db into .*saved; /u),
  });
});

interface EventRows {
  events_log: {
    subject_type: string;
    subject_id: string;
    erased: number;
    payload: Uint8Array | null;
  };
}

test('it reports cleanup pending and exits 1 when a reader blocks the scrub until stop', async () => {
  const ctx = setupTest();

  await ctx.run(['install']);

  const ruleID = await ctx.writeRuleAndStop('quartz-heron-4471');
  const sealed = await ctx.readSealedPayload(ruleID);

  await ctx.openReader();

  const crashed = await ctx.forgetThenCrash(ruleID);

  invariant(ctx.readStoreBytes().includes(sealed), 'the crash left no sealed bytes');

  const code = await ctx.run(['start']);

  const holdsSealed = ctx.readStoreBytes().includes(sealed);

  const forget = await ctx.readForgetState(ruleID);

  // The scrub worker warns on each round the reader blocks, as many times as rounds ran.
  const warning = 'worker warning: kernel.scrub: ';
  const lines = ctx.lines.slice(1);

  expect({
    crashed,
    code,
    lines: lines.filter((line) => !line.startsWith(warning)),
    hasWarned: lines.some((line) => line.startsWith(warning)),
    holdsSealed,
    forget,
  }).toStrictEqual({
    crashed: { signal: 'SIGKILL', output: 'scrub-reached\n' },
    code: 1,
    lines: [
      expect.stringMatching(/^running /u),
      expect.stringMatching(/^stop error: scrub: /u),
      'stopped',
    ],
    hasWarned: true,
    holdsSealed: true,
    forget: { isErased: true, hasPayload: false },
  });
});
