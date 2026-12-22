import { expect, onTestFinished, spyOn, test } from 'bun:test';
import {
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createConnection } from 'node:net';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { buildNixieClient, clientHeaderName } from '@heynixie/contract';
import { createFolderStorage } from '@heynixie/files';
import { encodeTestPicture } from '@heynixie/files/test-utils';
import type { ToolTargetResolver } from '@heynixie/sandbox';
import { startImpRuntime, startImpSandboxes } from '@heynixie/sandbox-imp';
import { startFakeImp } from '@heynixie/sandbox-imp/test-utils';
import { openSqliteStore, openWriterLock } from '@heynixie/store-sqlite';
import { openBusyReader, readTableRows } from '@heynixie/store-sqlite/test-utils';
import { systemClock } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { openNodeFolder } from './files/open-node-folder.ts';
import { requestHostBackup } from './host/request-host-backup.ts';
import type { ModelHostPorts } from './model-guest/start-model-from-settings.ts';
import { runNixieCommand } from './run-nixie-command.ts';
import type { CommandIO } from './run-nixie-command.ts';
import { createNixieInstallation } from './start/install-nixie-host.ts';
import { openNixieKeyRing } from './start/open-nixie-key-ring.ts';
import { startNixieHost } from './start/start-nixie-host.ts';
import { systemIDs } from './start/system-ids.ts';
import { writeInstalledStore } from './test-utils/write-installed-store.ts';

function setupTest() {
  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  const folder = mkdtempSync(join(tmpdir(), 'nixie-command-'));

  stack.defer(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const rootKeyPath = join(folder, 'root.key');

  writeFileSync(rootKeyPath, crypto.getRandomValues(new Uint8Array(32)));

  const dataPath = join(folder, 'nixie.db');
  const lines: string[] = [];

  const run = (
    argv: readonly string[],
    extraEnv: Readonly<Record<string, string>> = {},
    io: Partial<Pick<CommandIO, 'modelPorts' | 'stopRequested'>> = {},
  ) =>
    runNixieCommand({
      argv,
      fetch,
      env: { NIXIE_DATA_PATH: dataPath, NIXIE_ROOT_KEY_PATH: rootKeyPath, ...extraEnv },
      print: (line) => {
        lines.push(line);
      },
      stopRequested: Promise.resolve(),
      ...io,
    });

  // runs nixie start in this process until the test stops it or ends
  const startUntilStopped = (
    extraEnv: Readonly<Record<string, string>>,
    io: Partial<Pick<CommandIO, 'modelPorts'>> = {},
  ) => {
    const stop = Promise.withResolvers<void>();
    const exit = run(['start'], extraEnv, { ...io, stopRequested: stop.promise });

    const stopStarted = () => {
      stop.resolve();

      return exit;
    };

    stack.defer(async () => {
      await stopStarted();
    });

    return { stop: stopStarted };
  };

  return {
    folder,
    rootKeyPath,
    dataPath,
    socketPath: `${dataPath}.host.sock`,
    lines,
    run,
    startUntilStopped,
    modelEnv: {
      NIXIE_MODEL_API: 'anthropic-messages',
      NIXIE_MODEL: 'garden-model-1',
      NIXIE_MODEL_BASE_URL: 'https://models.example.test',
      NIXIE_MODEL_EFFORT: 'medium',
      NIXIE_MODEL_KEY_PATH: join(folder, 'model.key'),
      NIXIE_MODEL_CONTEXT_WINDOW: '200000',
      NIXIE_IMPD_URL: 'http://127.0.0.1:9',
      NIXIE_IMPD_TOKEN_PATH: join(folder, 'impd.token'),
      NIXIE_MODEL_IMAGE: `guest@sha256:${'a'.repeat(64)}`,
    },
    writeInstalledStore: () => writeInstalledStore(folder),

    // starts nixie with its host socket alone, and waits until it runs
    startRunning: async (extraEnv: Readonly<Record<string, string>> = {}) => {
      const started = startUntilStopped(extraEnv);

      await waitFor(() => {
        invariant(
          lines.some((line) => line.startsWith('running ')),
          `nixie does not run yet: ${lines.join('\n')}`,
        );
      });

      return started;
    },

    // holds the store's writer lock, as a restore does while it runs
    holdWriterLock: () => {
      const lock = openWriterLock(dataPath);

      invariant(lock.kind === 'held', `the writer lock was not taken: ${lock.kind}`);

      stack.defer(() => {
        lock.release();
      });
    },

    // stands for the socket a killed nixie leaves: a listener removes only the name it opened, so
    // the renamed socket stays, and nothing answers on it
    leaveHostSocket: () => {
      const openedPath = join(folder, 'opened.sock');
      const listener = Bun.listen({ unix: openedPath, socket: { data: () => void 0 } });

      stack.defer(() => {
        listener.stop(true);
      });

      renameSync(openedPath, `${dataPath}.host.sock`);

      listener.stop(true);

      invariant(existsSync(`${dataPath}.host.sock`), 'the listener took its socket away');
    },

    // stands for the store a killed nixie leaves, with its log beside it: the files as they are
    // while a host runs, put back once the host has stopped and cleared the log
    leaveStoreLog: async () => {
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

      stack.defer(async () => {
        await started.nixie.stop();
      });

      const files = ['', '-wal', '-shm'].map((suffix) => ({
        path: `${dataPath}${suffix}`,
        bytes: readFileSync(`${dataPath}${suffix}`),
      }));

      await started.nixie.stop();

      for (const file of files) {
        writeFileSync(file.path, file.bytes);
      }
    },

    // holds a read on the store until the test ends, as a backup or inspection tool would
    holdRead: () => {
      const reader = openBusyReader(dataPath);

      stack.defer(() => {
        reader.release();
      });
    },

    // installs the store as a release without the timers' last migration would, so the next start
    // upgrades it; an install writes no timer, so it runs without that migration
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

    // each folder beside the store that holds an upgrade copy, with the files in it
    readUpgradeCopies: () =>
      readdirSync(folder)
        .filter((name) => name.startsWith('nixie.db.schema-'))
        .map((name) => ({ name, files: readdirSync(join(folder, name)).toSorted() })),

    // every file in the test's folder with its bytes, and each folder by name
    readFolder: () =>
      Object.fromEntries(
        readdirSync(folder)
          .toSorted()
          .map((name) => {
            const path = join(folder, name);

            return [
              name,
              statSync(path).isDirectory() ? 'folder' : readFileSync(path).toString('base64'),
            ];
          }),
      ),
    readBackupRecord: (): unknown => JSON.parse(readFileSync(`${dataPath}.last-backup`, 'utf8')),
    readFiles: (name: string) => readdirSync(join(folder, name)).toSorted(),

    // each file in a folder of the test's folder, with its text
    readTexts: (name: string) =>
      Object.fromEntries(
        readdirSync(join(folder, name))
          .toSorted()
          .map((file) => [file, readFileSync(join(folder, name, file), 'utf8')]),
      ),

    // a folder of the test's folder holding these files, as the folder storage keeps files
    writeFilesFolder: (name: string, files: Readonly<Record<string, string>>) => {
      mkdirSync(join(folder, name), { recursive: true });

      for (const [file, text] of Object.entries(files)) {
        writeFileSync(join(folder, name, file), text);
      }

      return join(folder, name);
    },

    // serves the API on a free port until the test stops it or ends
    startServed: async () => {
      const started = startUntilStopped({ NIXIE_PORT: '0' });

      const url = await waitFor(() => {
        const serving = lines.find((line) => line.startsWith('serving '));

        invariant(serving !== undefined, `nixie does not serve yet: ${lines.join('\n')}`);

        return serving.slice('serving '.length);
      });

      const buildClient = (headers: Readonly<Record<string, string>>) =>
        buildNixieClient({
          baseURL: url,
          fetch: (input, init) => fetch(input, init),
          headers: { [clientHeaderName]: 'test', ...headers },
        });

      return {
        ...started,

        // signs a device in with the code that nixie enrol-code prints
        enrolDevice: async () => {
          await run(['enrol-code']);

          const code = /^enrolment code (?<code>\S+),/u.exec(lines.at(-1) ?? '')?.groups?.['code'];

          invariant(code !== undefined, 'nixie enrol-code printed no code');

          const enrolled = await buildClient({}).session.enrol({
            clientActionID: 'enrol-laptop',
            code,
            deviceName: 'Laptop',
            tokenDelivery: 'bearer',
          });

          invariant(enrolled.token !== undefined, 'the enrolment sent no bearer token');

          return {
            sessionID: enrolled.sessionID,
            client: buildClient({ authorization: `Bearer ${enrolled.token}` }),
          };
        },
      };
    },

    // a model whose sandboxes run on a fake impd
    startFakeModel: async () => {
      const imp = await startFakeImp();

      const openSandboxes = (toolTarget: ToolTargetResolver) =>
        startImpSandboxes({ port: imp.port, toolTarget, guestToolPort: imp.guestToolPort });

      const modelPorts: ModelHostPorts = {
        openSandboxes: (toolTarget) => Promise.resolve(openSandboxes(toolTarget)),
        openRuntime: () => startImpRuntime({ port: imp.port, images: [] }),
        readGuestScript: () => Promise.resolve(new Uint8Array(8)),
      };

      return {
        imp,
        modelPorts,

        // leaves a guest's sandbox on the fake impd, as a crashed run of that owner does
        leaveGuest: (owner: string) =>
          openSandboxes(() => ({ path: join(folder, 'tools.sock') })).create({
            image: 'nixie-model-guest',
            owner,
            limits: { vcpus: 1, memoryMiB: 256, diskMiB: 1024 },
            toolRoute: false,
          }),
      };
    },

    // starts the host in this process with its files in a folder, as nixie start does with
    // NIXIE_FILES_DIR set
    startFilesHost: async (filesDir: string) => {
      const started = await startNixieHost(
        { dataPath, rootKeyPath, zone: 'UTC' },
        {
          clock: systemClock,
          ids: systemIDs,
          onCommitHookError: (error) => {
            throw error;
          },
          fileStorage: createFolderStorage(openNodeFolder(filesDir)),
        },
      );

      invariant(started.kind === 'started', 'the host did not start');

      stack.defer(async () => {
        await started.nixie.stop();
      });

      return started.nixie;
    },

    // the installation's own ID, read by a host that then stops
    readInstallationID: async () => {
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

      await started.nixie.stop();

      return started.nixie.installationID;
    },

    // whether anything still listens on the model broker's socket beside a store
    probeModelBroker: (brokerDataPath: string = dataPath) =>
      new Promise<'listening' | 'closed'>((resolve) => {
        const socket = createConnection(`${brokerDataPath}.model.sock`);

        socket.once('connect', () => {
          socket.destroy();

          resolve('listening');
        });

        socket.once('error', () => {
          resolve('closed');
        });
      }),

    // opens the store as a new host would, and closes it again, so a store left locked shows
    reopenStore: async () => {
      const opened = await openSqliteStore(dataPath, {
        onCommitHookError: (error) => {
          throw error;
        },
      });

      if (opened.kind === 'opened') {
        await opened.store.close();
      }

      return opened.kind;
    },
  };
}

test.each([
  ['a command it does not know', ['grow']],
  ['a known command followed by another argument', ['start', 'now']],
  ['no command', []],
  ['a backup that names no folder', ['backup']],
  ['a backup followed by another argument', ['backup', '--to', 'saved', 'now']],
  ['an export that names no file', ['export']],
  ['an export followed by another argument', ['export', '--to', 'log.db', 'now']],
  ['a restore that names no folder', ['restore', '--yes']],
  ['a restore with a flag it does not read', ['restore', '--from', 'saved', '--force']],
])('it refuses %s with the usage line and exit code 2', async (_name, argv) => {
  const ctx = setupTest();

  const code = await ctx.run(argv);

  expect({ code, lines: ctx.lines }).toStrictEqual({
    code: 2,
    lines: [expect.stringMatching(/^usage: nixie install \| nixie start \| nixie enrol-code/u)],
  });
});

test('it installs a store and says where', async () => {
  const ctx = setupTest();

  const code = await ctx.run(['install']);

  expect({ code, lines: ctx.lines }).toStrictEqual({
    code: 0,
    lines: [`installed ${ctx.dataPath}`],
  });
});

test('it refuses a second install of the same store with exit code 1', async () => {
  const ctx = setupTest();

  await ctx.run(['install']);

  const code = await ctx.run(['install']);

  expect({ code, line: ctx.lines.at(-1) }).toStrictEqual({
    code: 1,
    line: `refused exists: a file is already at ${ctx.dataPath}, left by an earlier install or import; move the file aside and check what it holds before you run again`,
  });
});

test('it refuses to start a store nobody installed, and says to install first', async () => {
  const ctx = setupTest();

  const code = await ctx.run(['start']);

  expect({ code, lines: ctx.lines }).toStrictEqual({
    code: 1,
    lines: [`refused not-installed: no store at ${ctx.dataPath}; run nixie install first`],
  });
});

test('it starts and stops an installed store with no server when NIXIE_PORT is unset', async () => {
  const ctx = setupTest();

  await ctx.run(['install']);

  const code = await ctx.run(['start']);

  expect({ code, lines: ctx.lines.slice(1) }).toStrictEqual({
    code: 0,
    lines: [`running ${ctx.dataPath}`, 'stopped'],
  });
});

test('it copies a store it upgrades beside the data file, and takes the keys out once the start is good', async () => {
  const ctx = setupTest();

  await ctx.installOneMigrationBehind();

  const code = await ctx.run(['start']);

  expect({ code, lines: ctx.lines, copies: ctx.readUpgradeCopies() }).toStrictEqual({
    code: 0,
    lines: [`running ${ctx.dataPath}`, 'stopped'],
    copies: [{ name: expect.stringMatching(/^nixie\.db\.schema-\d+$/u), files: ['nixie.db'] }],
  });
});

test('it reports cleanup pending and exits 1 when a reader blocks the scrub until stop', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();
  await ctx.leaveStoreLog();

  ctx.holdRead();

  const started = await ctx.startRunning();

  const warning = 'worker warning: kernel.scrub: ';

  await waitFor(() => {
    invariant(
      ctx.lines.some((line) => line.startsWith(warning)),
      `nixie warned of no blocked scrub: ${ctx.lines.join('\n')}`,
    );
  });

  const code = await started.stop();

  expect({
    code,
    lines: ctx.lines.filter((line) => !line.startsWith(warning)),
  }).toStrictEqual({
    code: 1,
    lines: [`running ${ctx.dataPath}`, expect.stringMatching(/^stop error: scrub: /u), 'stopped'],
  });
});

test('it refuses a start whose model settings are incomplete, before it opens the store', async () => {
  const ctx = setupTest();

  await ctx.run(['install']);

  const code = await ctx.run(['start'], {
    NIXIE_MODEL_API: 'anthropic-messages',
    NIXIE_MODEL: 'garden-model-1',
  });

  expect({ code, line: ctx.lines.at(-1) }).toStrictEqual({
    code: 1,
    line: 'refused model: NIXIE_MODEL_API is set, so set NIXIE_MODEL_BASE_URL, NIXIE_MODEL_EFFORT, NIXIE_MODEL_KEY_PATH, NIXIE_MODEL_CONTEXT_WINDOW, NIXIE_IMPD_URL, NIXIE_IMPD_TOKEN_PATH, NIXIE_MODEL_IMAGE too',
  });
});

test('it refuses a start that sets settings this build does not read, naming each', async () => {
  const ctx = setupTest();

  await ctx.run(['install']);

  const code = await ctx.run(['start'], { NIXIE_DEFINITIONS_DIR: '/definitions' });

  expect({ code, line: ctx.lines.at(-1) }).toStrictEqual({
    code: 1,
    line: 'refused not-wired: this build reads none of these yet; unset NIXIE_DEFINITIONS_DIR',
  });
});

test('it refuses NIXIE_WAKE_AFTER without a model, with the usage line', async () => {
  const ctx = setupTest();

  await ctx.run(['install']);

  const code = await ctx.run(['start'], { NIXIE_WAKE_AFTER: '15m' });

  expect({ code, line: ctx.lines.at(-1) }).toStrictEqual({
    code: 2,
    line: expect.stringMatching(
      /^usage: .*; NIXIE_WAKE_AFTER wakes the model, so set NIXIE_MODEL_API and the model's settings too, or unset NIXIE_WAKE_AFTER$/u,
    ),
  });
});

test('it installs with NIXIE_WAKE_AFTER and no model, since install wakes nothing', async () => {
  const ctx = setupTest();

  const code = await ctx.run(['install'], { NIXIE_WAKE_AFTER: '15m' });

  expect({ code, lines: ctx.lines }).toStrictEqual({
    code: 0,
    lines: [`installed ${ctx.dataPath}`],
  });
});

test.each(['15', '0m', '1.5h', 'soon'])(
  'it refuses to start with NIXIE_WAKE_AFTER set to %p, and says how to write it',
  async (wakeAfter) => {
    const ctx = setupTest();

    await ctx.run(['install']);

    const code = await ctx.run(['start'], { NIXIE_WAKE_AFTER: wakeAfter });

    expect({ code, line: ctx.lines.at(-1) }).toStrictEqual({
      code: 2,
      line: expect.stringMatching(
        /^usage: .*; NIXIE_WAKE_AFTER must be a duration such as 500ms, 5s, 10m or 24h$/u,
      ),
    });
  },
);

test('it starts and stops with NIXIE_OWNER_NAME set and no model', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();

  const code = await ctx.run(['start'], { NIXIE_OWNER_NAME: 'Robin Ashgrove' });

  expect({ code, lines: ctx.lines }).toStrictEqual({
    code: 0,
    lines: [`running ${ctx.dataPath}`, 'stopped'],
  });
});

test('it names NIXIE_OWNER_NAME and NIXIE_WAKE_AFTER in the usage line', async () => {
  const ctx = setupTest();

  const code = await ctx.run(['grow']);

  expect({ code, lines: ctx.lines }).toStrictEqual({
    code: 2,
    lines: [
      expect.stringMatching(
        /; NIXIE_OWNER_NAME is the name the model calls you, and NIXIE_WAKE_AFTER, a duration such as 15m, wakes the idle conversation/u,
      ),
    ],
  });
});

test('it refuses an owner zone that is not an IANA time zone with the usage line and exit code 2', async () => {
  const ctx = setupTest();

  const code = await ctx.run(['install'], { NIXIE_OWNER_ZONE: 'Garden/Shed' });

  expect({ code, lines: ctx.lines }).toStrictEqual({
    code: 2,
    lines: [
      expect.stringMatching(
        /^usage: .*; NIXIE_OWNER_ZONE must be an IANA time zone, such as Australia\/Sydney$/u,
      ),
    ],
  });
});

test('it refuses an operator code when no nixie runs', async () => {
  const ctx = setupTest();

  const code = await ctx.run(['enrol-code']);

  expect({ code, lines: ctx.lines }).toStrictEqual({
    code: 1,
    lines: [
      `refused not-running: no nixie answers at ${ctx.dataPath}.host.sock; run nixie start first`,
    ],
  });
});

test('it refuses an operator code as not-running when a crashed nixie left its socket behind', async () => {
  const ctx = setupTest();

  ctx.leaveHostSocket();

  const code = await ctx.run(['enrol-code']);

  expect({ code, lines: ctx.lines }).toStrictEqual({
    code: 1,
    lines: [`refused not-running: no nixie answers at ${ctx.socketPath}; run nixie start first`],
  });
});

test('it names backup, restore and export with their flags in the usage line', async () => {
  const ctx = setupTest();

  await ctx.run([]);

  expect(ctx.lines).toStrictEqual([
    expect.stringMatching(
      /^usage: nixie install \| nixie start \| nixie enrol-code \| nixie backup --to <folder> \| nixie restore --from <folder> --yes \| nixie export --to <file>, /u,
    ),
  ]);
});

test('it backs up a running nixie through its host, which says how long it held writes', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();
  await ctx.startRunning();

  const saved = join(ctx.folder, 'saved');

  const code = await ctx.run(['backup', '--to', saved]);

  expect({ code, lines: ctx.lines.slice(1), files: ctx.readFiles('saved') }).toStrictEqual({
    code: 0,
    lines: [
      expect.stringMatching(/^backed up into .*saved, holding writes for \d+ ms$/u),
      expect.stringMatching(
        /^backed up .*nixie\.db into .*saved; the copy held writes for \d+ ms$/u,
      ),
      expect.stringMatching(/^the backup holds no root key/u),
    ],
    files: ['keys.db', 'nixie.db'],
  });
});

test("it refuses a host backup into a relative folder, so the host's working folder never decides where it goes", async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();
  await ctx.startRunning();

  const answer = await requestHostBackup(ctx.socketPath, fetch, 'saved', 60_000);

  expect({ answer, isRecorded: existsSync(`${ctx.dataPath}.last-backup`) }).toStrictEqual({
    answer: {
      kind: 'refused',
      reason: 'not-absolute',
      detail: 'saved is not an absolute path; name the folder by its absolute path',
    },
    isRecorded: false,
  });
});

test('it exports the log of a running nixie to a new file', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();
  await ctx.startRunning();

  const path = join(ctx.folder, 'log.db');

  const code = await ctx.run(['export', '--to', path]);

  expect({ code, lines: ctx.lines.slice(1) }).toStrictEqual({
    code: 0,
    lines: [
      `nixie wrote ${readTableRows(path, 'events').length} events to ${path}, with each text decrypted.`,
      '0 texts are gaps, because their keys are gone or their events are damaged.',
      '0 texts are left out, because they hold a secret or may hold one.',
      'The file holds your whole log in clear text and is readable by its owner only.',
    ],
  });
});

test.each([
  ['with a listener', { NIXIE_PORT: '0' }],
  ['before a listener is enabled', {}],
])('it refuses to export into the web folder %s', async (_case, listen) => {
  const ctx = setupTest();
  const webDir = join(ctx.folder, 'web');

  mkdirSync(join(webDir, 'assets'), { recursive: true });

  await ctx.writeInstalledStore();
  await ctx.startRunning({ ...listen, NIXIE_WEB_DIR: webDir });

  const path = join(webDir, 'assets', 'log.db');

  const code = await ctx.run(['export', '--to', path]);

  expect({ code, line: ctx.lines.at(-1), names: ctx.readFiles('web/assets') }).toStrictEqual({
    code: 1,
    line: `refused path-reserved: ${path} is in ${webDir}, which nixie can serve with no sign-in. Name a file outside it`,
    names: [],
  });
});

test('it exports to a relative path from the folder the command runs in', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();
  await ctx.startRunning();

  const path = join(ctx.folder, 'log.db');

  const code = await ctx.run(['export', '--to', relative(process.cwd(), path)]);

  expect({ code, isWritten: existsSync(path) }).toStrictEqual({ code: 0, isWritten: true });
});

test('it refuses to export the log of a stopped nixie, and says to start it first', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();

  const before = ctx.readFolder();

  const code = await ctx.run(['export', '--to', join(ctx.folder, 'log.db')]);

  expect({ code, lines: ctx.lines, folder: ctx.readFolder() }).toStrictEqual({
    code: 1,
    lines: [`refused not-running: no nixie answers at ${ctx.socketPath}; run nixie start first`],
    folder: before,
  });
});

test('it backs up a stopped nixie by opening the store, and records the backup beside it', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();

  const saved = join(ctx.folder, 'saved');

  const code = await ctx.run(['backup', '--to', saved]);

  expect({
    code,
    lines: ctx.lines,
    files: ctx.readFiles('saved'),
    record: ctx.readBackupRecord(),
  }).toStrictEqual({
    code: 0,
    lines: [
      expect.stringMatching(
        /^backed up .*nixie\.db into .*saved; the copy held writes for \d+ ms$/u,
      ),
      'the backup holds no root key, and opens only with the one nixie reads now: keep a copy of the root key file somewhere safe, apart from the backup',
    ],
    files: ['keys.db', 'nixie.db'],
    record: {
      version: 1,
      copyID: expect.any(String),
      takenAtMs: expect.any(Number),
      folder: saved,
    },
  });
});

test('it backs up the store itself when a crashed nixie left its socket behind', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();

  ctx.leaveHostSocket();

  const code = await ctx.run(['backup', '--to', join(ctx.folder, 'saved')]);

  expect({ code, lines: ctx.lines }).toStrictEqual({
    code: 0,
    lines: [
      expect.stringMatching(/^backed up .*nixie\.db into .*saved; /u),
      expect.stringMatching(/^the backup holds no root key/u),
    ],
  });
});

test("it copies a stopped nixie's files folder into the backup beside the store, and skips each .partial file", async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();

  const filesDir = ctx.writeFilesFolder('kept-files', {
    'b7e3c1a0-file': 'a picture of the beans',
    'c4d2f9e1-file': 'a recording of rain',
    'd5a8b6c3-file.partial': 'half a picture',
  });

  const code = await ctx.run(['backup', '--to', join(ctx.folder, 'saved')], {
    NIXIE_FILES_DIR: filesDir,
  });

  expect({
    code,
    files: ctx.readFiles('saved'),
    copied: ctx.readTexts(join('saved', 'files')),
  }).toStrictEqual({
    code: 0,
    files: ['files', 'keys.db', 'nixie.db'],
    copied: { 'b7e3c1a0-file': 'a picture of the beans', 'c4d2f9e1-file': 'a recording of rain' },
  });
});

test("it copies a running nixie's files folder into the backup its host writes, and skips each .partial file", async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();

  const filesDir = ctx.writeFilesFolder('kept-files', {
    'b7e3c1a0-file': 'a picture of the beans',
    'd5a8b6c3-file.partial': 'half a picture',
  });

  await ctx.startRunning({ NIXIE_FILES_DIR: filesDir });

  const code = await ctx.run(['backup', '--to', join(ctx.folder, 'saved')]);

  expect({
    code,
    line: ctx.lines.at(1),
    copied: ctx.readTexts(join('saved', 'files')),
  }).toStrictEqual({
    code: 0,
    line: expect.stringMatching(/^backed up into .*saved, holding writes for \d+ ms$/u),
    copied: { 'b7e3c1a0-file': 'a picture of the beans' },
  });
});

test('it leaves the root key out of the backup a running nixie writes when the root key file sits in the files folder', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();

  const filesDir = ctx.writeFilesFolder('kept-files', {
    'b7e3c1a0-file': 'a picture of the beans',
  });

  renameSync(ctx.rootKeyPath, join(filesDir, 'root.key'));

  await ctx.startRunning({
    NIXIE_FILES_DIR: filesDir,
    NIXIE_ROOT_KEY_PATH: join(filesDir, 'root.key'),
  });

  const code = await ctx.run(['backup', '--to', join(ctx.folder, 'saved')]);

  expect({ code, copied: ctx.readTexts(join('saved', 'files')) }).toStrictEqual({
    code: 0,
    copied: { 'b7e3c1a0-file': 'a picture of the beans' },
  });
});

test('it leaves a hard link to the root key out of the backup of a stopped nixie', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();

  const filesDir = ctx.writeFilesFolder('kept-files', {
    'b7e3c1a0-file': 'a picture of the beans',
  });

  linkSync(ctx.rootKeyPath, join(filesDir, 'spare.key'));

  const code = await ctx.run(['backup', '--to', join(ctx.folder, 'saved')], {
    NIXIE_FILES_DIR: filesDir,
  });

  expect({ code, copied: ctx.readTexts(join('saved', 'files')) }).toStrictEqual({
    code: 0,
    copied: { 'b7e3c1a0-file': 'a picture of the beans' },
  });
});

test('it refuses a backup of a stopped nixie with a files folder while NIXIE_ROOT_KEY_PATH is unset, and writes no backup or record', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();

  const filesDir = ctx.writeFilesFolder('kept-files', {
    'b7e3c1a0-file': 'a picture of the beans',
  });

  const code = await ctx.run(['backup', '--to', join(ctx.folder, 'saved')], {
    NIXIE_FILES_DIR: filesDir,
    NIXIE_ROOT_KEY_PATH: '',
  });

  expect({
    code,
    lines: ctx.lines,
    made: ['saved', 'saved.partial', 'nixie.db.last-backup'].filter((name) =>
      existsSync(join(ctx.folder, name)),
    ),
  }).toStrictEqual({
    code: 1,
    lines: [
      expect.stringMatching(
        /^refused no-root-key-path: NIXIE_ROOT_KEY_PATH is unset, so the backup can't tell the root key from the files in .*kept-files; set it to the root key file nixie start reads, then back up again$/u,
      ),
    ],
    made: [],
  });
});

test('it refuses a backup of a stopped nixie with a files folder when NIXIE_ROOT_KEY_PATH names no file, and writes no backup or record', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();

  const filesDir = ctx.writeFilesFolder('kept-files', {
    'b7e3c1a0-file': 'a picture of the beans',
  });

  const code = await ctx.run(['backup', '--to', join(ctx.folder, 'saved')], {
    NIXIE_FILES_DIR: filesDir,
    NIXIE_ROOT_KEY_PATH: join(ctx.folder, 'moved.key'),
  });

  expect({
    code,
    lines: ctx.lines,
    made: ['saved', 'saved.partial', 'nixie.db.last-backup'].filter((name) =>
      existsSync(join(ctx.folder, name)),
    ),
  }).toStrictEqual({
    code: 1,
    lines: [
      expect.stringMatching(
        /^refused no-root-key: NIXIE_ROOT_KEY_PATH names .*moved\.key, where no file is, so the backup can't tell the root key from the files in .*kept-files; set it to the root key file nixie start reads, then back up again$/u,
      ),
    ],
    made: [],
  });
});

test('it refuses a backup of a stopped nixie with a files folder when NIXIE_ROOT_KEY_PATH names a folder, and writes no backup or record', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();

  const filesDir = ctx.writeFilesFolder('kept-files', {
    'b7e3c1a0-file': 'a picture of the beans',
  });

  const code = await ctx.run(['backup', '--to', join(ctx.folder, 'saved')], {
    NIXIE_FILES_DIR: filesDir,
    NIXIE_ROOT_KEY_PATH: filesDir,
  });

  expect({
    code,
    lines: ctx.lines,
    made: ['saved', 'saved.partial', 'nixie.db.last-backup'].filter((name) =>
      existsSync(join(ctx.folder, name)),
    ),
  }).toStrictEqual({
    code: 1,
    lines: [
      expect.stringMatching(
        /^refused no-root-key: NIXIE_ROOT_KEY_PATH names .*kept-files, where no file is, so the backup can't tell the root key from the files in .*kept-files; set it to the root key file nixie start reads, then back up again$/u,
      ),
    ],
    made: [],
  });
});

test('it refuses a backup when NIXIE_FILES_DIR names a folder that does not exist, and writes no backup or record', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();

  const code = await ctx.run(['backup', '--to', join(ctx.folder, 'saved')], {
    NIXIE_FILES_DIR: join(ctx.folder, 'kept-files'),
  });

  expect({
    code,
    lines: ctx.lines,
    made: ['saved', 'saved.partial', 'saved.partial.partial', 'nixie.db.last-backup'].filter(
      (name) => existsSync(join(ctx.folder, name)),
    ),
  }).toStrictEqual({
    code: 1,
    lines: [
      expect.stringMatching(
        /^refused no-files-folder: NIXIE_FILES_DIR names .*kept-files, which does not exist; /u,
      ),
    ],
    made: [],
  });
});

test('it refuses a backup when NIXIE_FILES_DIR names a file, and writes no backup or record', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();

  writeFileSync(join(ctx.folder, 'kept-files'), 'a note where the folder should be');

  const code = await ctx.run(['backup', '--to', join(ctx.folder, 'saved')], {
    NIXIE_FILES_DIR: join(ctx.folder, 'kept-files'),
  });

  expect({
    code,
    lines: ctx.lines,
    made: ['saved', 'saved.partial', 'saved.partial.partial', 'nixie.db.last-backup'].filter(
      (name) => existsSync(join(ctx.folder, name)),
    ),
  }).toStrictEqual({
    code: 1,
    lines: [
      expect.stringMatching(
        /^refused no-files-folder: NIXIE_FILES_DIR names .*kept-files, which is not a folder; point NIXIE_FILES_DIR at the folder nixie start keeps its files in, then back up again$/u,
      ),
    ],
    made: [],
  });
});

test('it refuses a backup into a folder that exists, and leaves the folder as it was', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();

  mkdirSync(join(ctx.folder, 'saved'));

  const code = await ctx.run(['backup', '--to', join(ctx.folder, 'saved')]);

  expect({ code, lines: ctx.lines, files: ctx.readFiles('saved') }).toStrictEqual({
    code: 1,
    lines: [
      expect.stringMatching(/^refused folder-exists: .*saved or its \.partial folder exists/u),
    ],
    files: [],
  });
});

test('it backs up past a stray saved.partial.partial folder when the files live in the store', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();

  mkdirSync(join(ctx.folder, 'saved.partial.partial'));

  const code = await ctx.run(['backup', '--to', join(ctx.folder, 'saved')]);

  expect({ code, files: ctx.readFiles('saved') }).toStrictEqual({
    code: 0,
    files: ['keys.db', 'nixie.db'],
  });
});

test('it refuses a backup with a files folder when saved.partial.partial exists, and leaves it as it was', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();

  const filesDir = ctx.writeFilesFolder('kept-files', { 'b7e3c1a0-file': 'a picture' });

  mkdirSync(join(ctx.folder, 'saved.partial.partial'));

  const code = await ctx.run(['backup', '--to', join(ctx.folder, 'saved')], {
    NIXIE_FILES_DIR: filesDir,
  });

  expect({
    code,
    lines: ctx.lines,
    files: ctx.readFiles('saved.partial.partial'),
    isMade: existsSync(join(ctx.folder, 'saved')),
  }).toStrictEqual({
    code: 1,
    lines: [
      expect.stringMatching(/^refused folder-exists: .*saved or its \.partial folder exists/u),
    ],
    files: [],
    isMade: false,
  });
});

test.each(['saved.partial', 'nixie.db.restoring', 'nixie.db.restore-keys', 'nixie.db.schema-7'])(
  'it refuses a backup into %s, a name nixie keeps for itself, and makes no folder or record',
  async (name) => {
    const ctx = setupTest();

    await ctx.writeInstalledStore();

    const code = await ctx.run(['backup', '--to', join(ctx.folder, name)]);

    expect({
      code,
      lines: ctx.lines,
      isMade: existsSync(join(ctx.folder, name)),
      isRecorded: existsSync(`${ctx.dataPath}.last-backup`),
    }).toStrictEqual({
      code: 1,
      lines: [
        expect.stringMatching(
          /^refused folder-reserved: .* is a name nixie keeps for itself; name another folder$/u,
        ),
      ],
      isMade: false,
      isRecorded: false,
    });
  },
);

test('it refuses a backup into a folder whose parent does not exist', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();

  const code = await ctx.run(['backup', '--to', join(ctx.folder, 'shelf', 'saved')]);

  expect({ code, lines: ctx.lines, isMade: existsSync(join(ctx.folder, 'shelf')) }).toStrictEqual({
    code: 1,
    lines: [
      expect.stringMatching(
        /^refused no-parent: .*shelf does not exist; make it first, or name a folder in one that does$/u,
      ),
    ],
    isMade: false,
  });
});

test('it refuses a backup of a data path with no store, and says to install first', async () => {
  const ctx = setupTest();

  const code = await ctx.run(['backup', '--to', join(ctx.folder, 'saved')]);

  expect({ code, lines: ctx.lines }).toStrictEqual({
    code: 1,
    lines: [`refused not-installed: no store at ${ctx.dataPath}; run nixie install first`],
  });
});

test('it refuses a backup while a restore holds the store, and writes no backup', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();

  ctx.holdWriterLock();

  const code = await ctx.run(['backup', '--to', join(ctx.folder, 'saved')]);

  expect({
    code,
    lines: ctx.lines,
    isWritten: existsSync(join(ctx.folder, 'saved')),
  }).toStrictEqual({
    code: 1,
    lines: [
      expect.stringMatching(
        /^refused store-locked: .* is held by a nixie that did not answer at .*, or by a restore; try again once it ends$/u,
      ),
    ],
    isWritten: false,
  });
});

test('it says what a restore loses before it asks for --yes, and without it changes nothing', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();
  await ctx.run(['backup', '--to', join(ctx.folder, 'saved')]);

  const before = ctx.readFolder();

  const code = await ctx.run(['restore', '--from', join(ctx.folder, 'saved')]);

  expect({ code, lines: ctx.lines.slice(2), folder: ctx.readFolder() }).toStrictEqual({
    code: 2,
    lines: [
      expect.stringMatching(
        /^warning: the restore replaces the store at .* and what nixie wrote since the backup is lost; what you forgot since the backup stays forgotten/u,
      ),
      expect.stringMatching(
        /^refused unconfirmed: to restore, run nixie restore --from .*saved --yes$/u,
      ),
    ],
    folder: before,
  });
});

test('it warns that a restore with no store brings back what you forgot, before it asks for --yes, and without it changes nothing', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();
  await ctx.run(['backup', '--to', join(ctx.folder, 'saved')]);

  rmSync(ctx.dataPath);

  const before = ctx.readFolder();

  const code = await ctx.run(['restore', '--from', join(ctx.folder, 'saved')]);

  expect({ code, lines: ctx.lines.slice(2), folder: ctx.readFolder() }).toStrictEqual({
    code: 2,
    lines: [
      `warning: there is no store at ${ctx.dataPath}, so the restore uses the keys in the backup, and anything you forgot after the backup comes back`,
      expect.stringMatching(/^refused unconfirmed: /u),
    ],
    folder: before,
  });
});

test("it adds each of the backup's files that the files folder lacks, and leaves a file already there as it was", async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();

  const filesDir = ctx.writeFilesFolder('kept-files', {
    'b7e3c1a0-file': 'a picture of the beans',
    'c4d2f9e1-file': 'a recording of rain',
  });

  await ctx.run(['backup', '--to', join(ctx.folder, 'saved')], { NIXIE_FILES_DIR: filesDir });

  rmSync(join(filesDir, 'c4d2f9e1-file'));
  writeFileSync(join(filesDir, 'b7e3c1a0-file'), 'the live picture of the beans');
  writeFileSync(join(filesDir, 'e9f0a2b4-file'), 'a picture taken since');

  const code = await ctx.run(['restore', '--from', join(ctx.folder, 'saved'), '--yes'], {
    NIXIE_FILES_DIR: filesDir,
  });

  expect({ code, files: ctx.readTexts('kept-files') }).toStrictEqual({
    code: 0,
    files: {
      'b7e3c1a0-file': 'the live picture of the beans',
      'c4d2f9e1-file': 'a recording of rain',
      'e9f0a2b4-file': 'a picture taken since',
    },
  });
});

test('it keeps a file you forgot after the backup forgotten through a restore onto the live store, and removes the bytes that the restore brought back', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();

  const filesDir = ctx.writeFilesFolder('kept-files', {});

  const picture = await encodeTestPicture({ width: 4, height: 3 }, 'png');
  const saving = await ctx.startFilesHost(filesDir);

  const made = await saving.you.actByName('files.upload', {
    name: 'beans.png',
    mediaType: 'image/png',
    bytes: picture.length,
  });

  invariant(made.kind === 'done', `the upload ended ${JSON.stringify(made)}`);

  const fileID = z.object({ file: z.string() }).parse(made.value).file;

  await saving.files.writeUpload(fileID, picture);

  const posted = await saving.you.act('conversation.post', { text: 'the beans', files: [fileID] });

  invariant(posted.kind === 'done', `the post ended ${JSON.stringify(posted)}`);

  await saving.stop();
  await ctx.run(['backup', '--to', join(ctx.folder, 'saved')], { NIXIE_FILES_DIR: filesDir });

  const forgetting = await ctx.startFilesHost(filesDir);

  await forgetting.you.act('conversation.forget', { messageID: posted.value.messageID });
  await forgetting.stop();

  await ctx.run(['restore', '--from', join(ctx.folder, 'saved'), '--yes'], {
    NIXIE_FILES_DIR: filesDir,
  });

  const restoredBytes = ctx.readFiles('kept-files');

  const restored = await ctx.startFilesHost(filesDir);
  const opened = await restored.you.actByName('files.open', { file: fileID });

  expect({ restoredBytes, opened }).toStrictEqual({
    restoredBytes: [fileID],
    opened: {
      kind: 'refused',
      actionID: expect.any(String),
      refusal: { kind: 'no-file' },
      sentence: 'The file is gone.',
    },
  });

  await waitFor(() => {
    expect(ctx.readFiles('kept-files')).toStrictEqual([]);
  });
});

test('it refuses a restore of a backup that holds files while NIXIE_FILES_DIR is unset, and changes nothing', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();

  const filesDir = ctx.writeFilesFolder('kept-files', { 'b7e3c1a0-file': 'a picture' });

  await ctx.run(['backup', '--to', join(ctx.folder, 'saved')], { NIXIE_FILES_DIR: filesDir });

  rmSync(filesDir, { recursive: true });

  const before = ctx.readFolder();

  const code = await ctx.run(['restore', '--from', join(ctx.folder, 'saved'), '--yes']);

  expect({ code, lines: ctx.lines.slice(2), folder: ctx.readFolder() }).toStrictEqual({
    code: 1,
    lines: [
      expect.stringMatching(
        /^refused no-files-dir: .*saved holds files, and NIXIE_FILES_DIR is unset; set NIXIE_FILES_DIR /u,
      ),
    ],
    folder: before,
  });
});

test('it refuses a restore of a backup that holds files when NIXIE_FILES_DIR names a file, before its warning, and changes nothing', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();

  const filesDir = ctx.writeFilesFolder('kept-files', { 'b7e3c1a0-file': 'a picture' });

  await ctx.run(['backup', '--to', join(ctx.folder, 'saved')], { NIXIE_FILES_DIR: filesDir });

  rmSync(filesDir, { recursive: true });
  writeFileSync(filesDir, 'a note where the folder was');

  const before = ctx.readFolder();

  const code = await ctx.run(['restore', '--from', join(ctx.folder, 'saved'), '--yes'], {
    NIXIE_FILES_DIR: filesDir,
  });

  expect({ code, lines: ctx.lines.slice(2), folder: ctx.readFolder() }).toStrictEqual({
    code: 1,
    lines: [
      expect.stringMatching(
        /^refused files-dir-not-folder: NIXIE_FILES_DIR names .*kept-files, which is not a folder; set NIXIE_FILES_DIR to the folder nixie start keeps its files in, then run the restore again$/u,
      ),
    ],
    folder: before,
  });
});

test('it refuses a restore while nixie runs, and leaves the store to the running nixie', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();
  await ctx.run(['backup', '--to', join(ctx.folder, 'saved')]);
  await ctx.startRunning();

  const code = await ctx.run(['restore', '--from', join(ctx.folder, 'saved'), '--yes']);

  expect({
    code,
    line: ctx.lines.at(-1),
    hasCopy: existsSync(`${ctx.dataPath}.restore-keys`),
  }).toStrictEqual({
    code: 1,
    line: `refused store-locked: nixie runs on ${ctx.dataPath}, or a backup or another restore holds it; stop nixie first`,
    hasCopy: false,
  });
});

test('it refuses check-encoder without NIXIE_ENCODER_DIR with the usage line and exit code 2', async () => {
  const ctx = setupTest();

  const code = await ctx.run(['check-encoder']);

  expect({ code, lines: ctx.lines }).toStrictEqual({
    code: 2,
    lines: [expect.stringMatching(/^usage: /u)],
  });
});

test('it stops the host and exits 1 when the host socket cannot open, and a later start works', async () => {
  const ctx = setupTest();
  const socketPath = `${ctx.dataPath}.host.sock`;

  await ctx.writeInstalledStore();

  // A folder at the socket's path, which nixie never removes.
  mkdirSync(socketPath);

  const failed = await ctx.run(['start']);

  rmSync(socketPath, { recursive: true });

  const started = await ctx.run(['start']);

  expect({ failed, started, lines: ctx.lines }).toStrictEqual({
    failed: 1,
    started: 0,
    lines: [
      expect.stringMatching(/^start failed at host-socket: .*host\.sock: /u),
      `running ${ctx.dataPath}`,
      'stopped',
    ],
  });
});

test('it refuses a model whose impd token file is missing, naming the settings to check, and a later start without the model works', async () => {
  const ctx = setupTest();

  await ctx.run(['install']);

  const code = await ctx.run(['start'], {
    NIXIE_MODEL_API: 'anthropic-messages',
    NIXIE_MODEL: 'garden-model-1',
    NIXIE_MODEL_BASE_URL: 'https://models.example.test',
    NIXIE_MODEL_EFFORT: 'medium',
    NIXIE_MODEL_KEY_PATH: '/nonexistent/model-key',
    NIXIE_MODEL_CONTEXT_WINDOW: '200000',
    NIXIE_IMPD_URL: 'http://127.0.0.1:9',
    NIXIE_IMPD_TOKEN_PATH: '/nonexistent/impd-token',
    NIXIE_MODEL_IMAGE: `guest@sha256:${'a'.repeat(64)}`,
  });

  const refusal = ctx.lines.at(-1);

  const later = await ctx.run(['start']);

  expect({ code, refusal, later }).toStrictEqual({
    code: 1,
    refusal: expect.stringMatching(
      /^refused model: .*impd-token.*; check the NIXIE_MODEL, NIXIE_CODE_IMAGE and NIXIE_IMPD settings and their files, or unset NIXIE_MODEL_API to start nixie without a model$/u,
    ),
    later: 0,
  });
});

test('it refuses to start a store nobody installed before it reads the model settings files', async () => {
  const ctx = setupTest();

  const code = await ctx.run(['start'], {
    NIXIE_MODEL_API: 'anthropic-messages',
    NIXIE_MODEL: 'garden-model-1',
    NIXIE_MODEL_BASE_URL: 'https://models.example.test',
    NIXIE_MODEL_EFFORT: 'medium',
    NIXIE_MODEL_KEY_PATH: '/nonexistent/model-key',
    NIXIE_MODEL_CONTEXT_WINDOW: '200000',
    NIXIE_IMPD_URL: 'http://127.0.0.1:9',
    NIXIE_IMPD_TOKEN_PATH: '/nonexistent/impd-token',
    NIXIE_MODEL_IMAGE: `guest@sha256:${'a'.repeat(64)}`,
  });

  expect({ code, lines: ctx.lines }).toStrictEqual({
    code: 1,
    lines: [`refused not-installed: no store at ${ctx.dataPath}; run nixie install first`],
  });
});

test('it asks for an operator code whatever the zone, port and wake settings hold', async () => {
  const ctx = setupTest();

  const code = await ctx.run(['enrol-code'], {
    NIXIE_OWNER_ZONE: 'Garden/Shed',
    NIXIE_PORT: 'eighty',
    NIXIE_WAKE_AFTER: 'soon',
    NIXIE_MODEL_API: 'anthropic-messages',
  });

  expect({ code, lines: ctx.lines }).toStrictEqual({
    code: 1,
    lines: [
      `refused not-running: no nixie answers at ${ctx.dataPath}.host.sock; run nixie start first`,
    ],
  });
});

test('it answers check-encoder with an empty NIXIE_ENCODER_DIR with the usage line alone, whatever else is set', async () => {
  const ctx = setupTest();

  const code = await ctx.run(['check-encoder'], {
    NIXIE_ENCODER_DIR: '',
    NIXIE_OWNER_ZONE: 'Garden/Shed',
    NIXIE_PORT: 'eighty',
  });

  expect({ code, lines: ctx.lines }).toStrictEqual({
    code: 2,
    lines: [
      expect.stringMatching(
        /^usage: nixie install \| nixie start \| nixie enrol-code.*by keywords alone$/u,
      ),
    ],
  });
});

test('it answers enrol-code with an empty NIXIE_DATA_PATH with the usage line', async () => {
  const ctx = setupTest();

  const code = await ctx.run(['enrol-code'], { NIXIE_DATA_PATH: '' });

  expect({ code, lines: ctx.lines }).toStrictEqual({
    code: 2,
    lines: [
      expect.stringMatching(
        /^usage: nixie install \| nixie start \| nixie enrol-code.*by keywords alone$/u,
      ),
    ],
  });
});

test.each([
  [
    'NIXIE_OWNER_ZONE',
    { NIXIE_OWNER_ZONE: 'Secret-Marker-91' },
    2,
    /^usage: nixie install .*; NIXIE_OWNER_ZONE must be an IANA time zone, such as Australia\/Sydney$/u,
  ],
  [
    'NIXIE_PORT',
    { NIXIE_PORT: 'Secret-Marker-91' },
    2,
    /^usage: nixie install .*; NIXIE_PORT must be a port number$/u,
  ],
  [
    'NIXIE_WAKE_AFTER',
    { NIXIE_WAKE_AFTER: 'Secret-Marker-91' },
    2,
    /^usage: nixie install .*; NIXIE_WAKE_AFTER must be a duration such as 500ms, 5s, 10m or 24h$/u,
  ],
  [
    'NIXIE_OWNER_TOKEN_PATH',
    { NIXIE_OWNER_TOKEN_PATH: 'Secret-Marker-91' },
    1,
    /^refused owner-token: nixie signs browsers in with enrolment codes now; unset NIXIE_OWNER_TOKEN_PATH, set NIXIE_PORT to serve, and run nixie enrol-code for a code$/u,
  ],
  [
    'NIXIE_DEFINITIONS_DIR',
    { NIXIE_DEFINITIONS_DIR: 'Secret-Marker-91' },
    1,
    /^refused not-wired: this build reads none of these yet; unset NIXIE_DEFINITIONS_DIR$/u,
  ],
  [
    'NIXIE_MODEL_CONTEXT_WINDOW',
    {
      NIXIE_MODEL_API: 'anthropic-messages',
      NIXIE_MODEL: 'Secret-Marker-91',
      NIXIE_MODEL_BASE_URL: 'https://models.example.test',
      NIXIE_MODEL_EFFORT: 'medium',
      NIXIE_MODEL_KEY_PATH: 'Secret-Marker-91',
      NIXIE_MODEL_CONTEXT_WINDOW: 'Secret-Marker-91',
      NIXIE_IMPD_URL: 'Secret-Marker-91',
      NIXIE_IMPD_TOKEN_PATH: 'Secret-Marker-91',
      NIXIE_MODEL_IMAGE: 'Secret-Marker-91',
    },
    1,
    /^refused model: set NIXIE_MODEL_CONTEXT_WINDOW to the model's context window in tokens$/u,
  ],
  [
    'NIXIE_MODEL_EFFORT',
    {
      NIXIE_MODEL_API: 'anthropic-messages',
      NIXIE_MODEL: 'Secret-Marker-91',
      NIXIE_MODEL_BASE_URL: 'https://models.example.test',
      NIXIE_MODEL_EFFORT: 'Secret-Marker-91',
      NIXIE_MODEL_KEY_PATH: 'Secret-Marker-91',
      NIXIE_MODEL_CONTEXT_WINDOW: '200000',
      NIXIE_IMPD_URL: 'Secret-Marker-91',
      NIXIE_IMPD_TOKEN_PATH: 'Secret-Marker-91',
      NIXIE_MODEL_IMAGE: 'Secret-Marker-91',
    },
    1,
    /^refused model: set effort to low, medium, high or xhigh; api, model, baseURL, effort and credential are NIXIE_MODEL_API, NIXIE_MODEL, NIXIE_MODEL_BASE_URL, NIXIE_MODEL_EFFORT and NIXIE_MODEL_CREDENTIAL$/u,
  ],
] as const)(
  'it refuses a start over a bad %s with its own refusal, printing no setting value',
  async (_name, extra, expectedCode, refusal) => {
    const ctx = setupTest();

    await ctx.run(['install']);

    const code = await ctx.run(['start'], extra);

    expect({ code, lines: ctx.lines }).toStrictEqual({
      code: expectedCode,
      lines: [`installed ${ctx.dataPath}`, expect.stringMatching(refusal)],
    });
  },
);

test('it signs a browser in with the code nixie enrol-code prints, lists your operations, and stops cleanly', async () => {
  const ctx = setupTest();

  await ctx.run(['install']);

  const served = await ctx.startServed();
  const device = await served.enrolDevice();
  const listed = await device.client.list({});

  const names = listed.operations.map((listing) => listing.operation);

  const exit = await served.stop();

  expect({
    printed: ctx.lines.filter((line) => line.startsWith('enrolment code ')),
    names,
    exit,
    isSocketLeft: existsSync(ctx.socketPath),
  }).toStrictEqual({
    printed: [
      expect.stringMatching(
        /^enrolment code \S+, works once until \d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u,
      ),
    ],
    names: expect.toIncludeAllMembers(['rules.list', 'rules.change', 'rules.test', 'devices.list']),
    exit: 0,
    isSocketLeft: false,
  });
});

test("it names you, the installation's owner, as the signed-in actor", async () => {
  const ctx = setupTest();

  await ctx.run(['install']);

  const served = await ctx.startServed();
  const device = await served.enrolDevice();
  const current = await device.client.session.current({});

  expect(current).toStrictEqual({
    sessionID: device.sessionID,
    actor: { id: expect.any(String), label: 'you' },
  });
});

test('it refuses to follow from a seq past the head of the log', async () => {
  const ctx = setupTest();

  await ctx.run(['install']);

  const served = await ctx.startServed();
  const device = await served.enrolDevice();

  const readFirstEvent = async () => {
    const stream = await device.client.follow({ afterSeq: 1_000_000 });

    for await (const event of stream) {
      return event;
    }

    return null;
  };

  await expect(readFirstEvent()).rejects.toMatchObject({ code: 'NOT_FOUND' });
});

test('it gives up on a socket that never answers, and says no nixie answers', async () => {
  const ctx = setupTest();
  const silent = Bun.listen({ unix: ctx.socketPath, socket: { data: () => void 0 } });

  onTestFinished(() => {
    silent.stop(true);
  });

  // the command's own wait is 3 s of real time, which no fake clock moves
  const timeout = AbortSignal.timeout.bind(AbortSignal);
  const waits = spyOn(AbortSignal, 'timeout').mockImplementation((waitMs) => timeout(waitMs / 30));

  onTestFinished(() => {
    waits.mockRestore();
  });

  const code = await ctx.run(['enrol-code']);

  expect({ code, lines: ctx.lines, waits: waits.mock.calls }).toStrictEqual({
    code: 1,
    lines: [expect.stringMatching(/^refused not-running: no nixie answers at /u)],
    waits: [[expect.toBeWithin(1, 10_000)]],
  });
});

test('it backs up the store itself when the socket never answers, once a short wait ends', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();

  const silent = Bun.listen({ unix: ctx.socketPath, socket: { data: () => void 0 } });

  onTestFinished(() => {
    silent.stop(true);
  });

  // the command's own wait is 3 s of real time, which no fake clock moves
  const timeout = AbortSignal.timeout.bind(AbortSignal);
  const waits = spyOn(AbortSignal, 'timeout').mockImplementation((waitMs) => timeout(waitMs / 30));

  onTestFinished(() => {
    waits.mockRestore();
  });

  const code = await ctx.run(['backup', '--to', join(ctx.folder, 'saved')]);

  expect({ code, lines: ctx.lines, waits: waits.mock.calls }).toStrictEqual({
    code: 0,
    lines: [
      expect.stringMatching(/^backed up .* into .*saved; the copy held writes for \d+ ms$/u),
      expect.stringMatching(/^the backup holds no root key/u),
    ],
    waits: [[expect.toBeWithin(1, 10_000)]],
  });
});

test("it starts the model from its settings, removes its own installation's leftover guests, and stops it with the host", async () => {
  const ctx = setupTest();

  const model = await ctx.startFakeModel();

  await ctx.run(['install']);

  const installationID = await ctx.readInstallationID();

  await model.leaveGuest(`model-guest-${installationID}`);

  const otherGuest = await model.leaveGuest('model-guest-9e41c7b2-0a6d-4f38-8b15-3c7d2e9f1a64');

  const started = ctx.startUntilStopped(ctx.modelEnv, { modelPorts: model.modelPorts });

  await waitFor(() => {
    expect(ctx.lines).toContain(`running ${ctx.dataPath}`);
  });

  const imps = await model.imp.impd.client.imps.list();
  const code = await started.stop();

  expect({
    code,
    adds: model.imp.imageAdds.map((image) => [image.name, image.ref]),
    left: imps.map((row) => row.name),
    lines: ctx.lines.slice(-1),
  }).toStrictEqual({
    code: 0,
    adds: [['nixie-model-guest', `guest@sha256:${'a'.repeat(64)}`]],
    left: [otherGuest.id],
    lines: ['stopped'],
  });
});

test('it stops the model and leaves the store free when the host refuses the root key', async () => {
  const ctx = setupTest();

  const model = await ctx.startFakeModel();

  await ctx.run(['install']);

  writeFileSync(ctx.rootKeyPath, crypto.getRandomValues(new Uint8Array(32)));

  const code = await ctx.run(['start'], ctx.modelEnv, { modelPorts: model.modelPorts });

  expect({
    code,
    line: ctx.lines.at(-1),
    broker: await ctx.probeModelBroker(),
    store: await ctx.reopenStore(),
  }).toStrictEqual({
    code: 1,
    line: expect.stringMatching(/^refused key: /u),
    broker: 'closed',
    store: 'opened',
  });
});

test('it stops the host and the model when the host socket cannot open', async () => {
  const ctx = setupTest();

  const model = await ctx.startFakeModel();

  await ctx.run(['install']);

  // A folder at the socket's path, which nixie never removes.
  mkdirSync(ctx.socketPath);

  const code = await ctx.run(['start'], ctx.modelEnv, { modelPorts: model.modelPorts });

  expect({
    code,
    line: ctx.lines.at(-1),
    broker: await ctx.probeModelBroker(),
    store: await ctx.reopenStore(),
  }).toStrictEqual({
    code: 1,
    line: expect.stringMatching(/^start failed at host-socket: /u),
    broker: 'closed',
    store: 'opened',
  });
});

test('it stops the model and frees the store, before the host starts, when the port is taken', async () => {
  const ctx = setupTest();

  const model = await ctx.startFakeModel();

  await ctx.run(['install']);

  const taken = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response('taken') });

  onTestFinished(async () => {
    await taken.stop(true);
  });

  const code = await ctx.run(
    ['start'],
    { ...ctx.modelEnv, NIXIE_PORT: String(taken.port) },
    { modelPorts: model.modelPorts },
  );

  expect({
    code,
    line: ctx.lines.at(-1),
    hostSocket: existsSync(ctx.socketPath),
    broker: await ctx.probeModelBroker(),
    store: await ctx.reopenStore(),
  }).toStrictEqual({
    code: 1,
    line: expect.stringMatching(/^start failed at serve: port \d+: /u),
    hostSocket: false,
    broker: 'closed',
    store: 'opened',
  });
});

test("it refuses a second start of a running store as store-locked, and leaves the running start's model serving", async () => {
  const ctx = setupTest();

  const first = await ctx.startFakeModel();
  const second = await ctx.startFakeModel();

  await ctx.run(['install']);

  ctx.startUntilStopped(ctx.modelEnv, { modelPorts: first.modelPorts });

  await waitFor(() => {
    expect(ctx.lines).toContain(`running ${ctx.dataPath}`);
  });

  const code = await ctx.run(['start'], ctx.modelEnv, { modelPorts: second.modelPorts });

  expect({ code, line: ctx.lines.at(-1), broker: await ctx.probeModelBroker() }).toStrictEqual({
    code: 1,
    line: expect.stringMatching(/^refused store-locked: /u),
    broker: 'listening',
  });
});

test('it stops the host and the model, frees the store and exits 1 when removing its leftover guests fails', async () => {
  const ctx = setupTest();

  const model = await ctx.startFakeModel();

  await ctx.run(['install']);

  const installationID = await ctx.readInstallationID();

  await model.leaveGuest(`model-guest-${installationID}`);

  model.imp.removalsToRefuse = 1;

  const code = await ctx.run(['start'], ctx.modelEnv, { modelPorts: model.modelPorts });

  expect({
    code,
    line: ctx.lines.at(-1),
    hostSocket: existsSync(ctx.socketPath),
    broker: await ctx.probeModelBroker(),
    store: await ctx.reopenStore(),
  }).toStrictEqual({
    code: 1,
    line: 'start failed at claim: Error: the connection to impd dropped',
    hostSocket: false,
    broker: 'closed',
    store: 'opened',
  });
});

test('it starts two stores in one folder, each with a model broker of its own', async () => {
  const ctx = setupTest();

  const first = await ctx.startFakeModel();
  const second = await ctx.startFakeModel();

  const secondDataPath = join(ctx.folder, 'second.db');
  const secondEnv = { ...ctx.modelEnv, NIXIE_DATA_PATH: secondDataPath };

  await ctx.run(['install']);
  await ctx.run(['install'], { NIXIE_DATA_PATH: secondDataPath });

  ctx.startUntilStopped(ctx.modelEnv, { modelPorts: first.modelPorts });
  ctx.startUntilStopped(secondEnv, { modelPorts: second.modelPorts });

  await waitFor(() => {
    expect(ctx.lines).toIncludeAllMembers([`running ${ctx.dataPath}`, `running ${secondDataPath}`]);
  });

  expect({
    first: await ctx.probeModelBroker(),
    second: await ctx.probeModelBroker(secondDataPath),
  }).toStrictEqual({ first: 'listening', second: 'listening' });
});
