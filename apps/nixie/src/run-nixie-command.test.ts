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
import { readFile } from 'node:fs/promises';
import { createConnection } from 'node:net';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { buildNixieClient, clientHeaderName } from '@heynixie/contract';
import { seedRecordedVersion } from '@heynixie/events/test-utils';
import { createFolderStorage } from '@heynixie/files';
import { encodeTestPicture } from '@heynixie/files/test-utils';
import { requestAction, requestBackup } from '@heynixie/local-server';
import { parseLogLines } from '@heynixie/logger';
import { startImpRuntime } from '@heynixie/sandbox-imp';
import { startHostImpd } from '@heynixie/sandbox-imp/test-utils';
import {
  createUpgradeCopy,
  openNodeFolder,
  openRootKeyRing,
  openSqliteStore,
  openWriterLock,
} from '@heynixie/store-sqlite';
import {
  openBusyReader,
  readTableRows,
  recordWorkers,
  throwHookFailure,
  writeDamagedPage,
} from '@heynixie/store-sqlite/test-utils';
import { systemClock, toSettledResult } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import { claimFreePorts } from '@zgeoff/testing/process';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { runNixieCommand } from './run-nixie-command.ts';
import type { CommandIO } from './run-nixie-command.ts';
import { createNixieInstallation } from './start/install-nixie-host.ts';
import { openImpdRuntime } from './start/open-impd-runtime.ts';
import { startNixieHost } from './start/start-nixie-host.ts';
import { systemIDs } from './start/system-ids.ts';
import { findServingURL } from './test-utils/find-serving-url.ts';
import { writeInstalledStore } from './test-utils/write-installed-store.ts';

// The model files never download in a test, so a test that needs them runs only where this names a
// folder that holds them.
const encoderDir = process.env['NIXIE_ENCODER_DIR'] ?? '';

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
    io: Partial<
      Pick<CommandIO, 'clock' | 'openRuntime' | 'print' | 'readVolume' | 'stopRequested'>
    > = {},
  ) =>
    runNixieCommand({
      argv,
      fetch,
      env: { NIXIE_DATA_PATH: dataPath, NIXIE_ROOT_KEY_PATH: rootKeyPath, ...extraEnv },
      print: (line) => {
        lines.push(line);
      },
      stopRequested: Promise.resolve(),
      readText: (path) => readFile(path, 'utf8'),
      openRuntime: openImpdRuntime,
      readGuestScript: () => Promise.resolve(new Uint8Array(8)),
      ...io,
    });

  // runs nixie start in this process until the test stops it or ends
  const startUntilStopped = (
    extraEnv: Readonly<Record<string, string>>,
    io: Partial<Pick<CommandIO, 'openRuntime' | 'readVolume'>> = {},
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

  // starts the host in this process with its files in a folder, as nixie start does with
  // NIXIE_FILES_DIR set
  const startFilesHost = async (filesDir: string) => {
    const started = await startNixieHost(
      { dataPath, rootKeyPath, homeZone: 'UTC' },
      {
        clock: systemClock,
        ids: systemIDs,
        log: throwHookFailure,
        fileStorage: createFolderStorage(openNodeFolder(filesDir)),
      },
    );

    invariant(started.kind === 'started', 'the host did not start');

    stack.defer(async () => {
      await started.nixie.stop({ graceMs: 0 });
    });

    return started.nixie;
  };

  return {
    folder,
    rootKeyPath,
    dataPath,
    socketPath: `${dataPath}.host.sock`,
    lines,

    // What nixie start has written to its log.
    readLog: () => parseLogLines(lines.join('\n')),
    run,
    startUntilStopped,
    modelEnv: {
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
          parseLogLines(lines.join('\n')).some((line) => line.event === 'nixie.running'),
          `nixie does not run yet: ${lines.join('\n')}`,
        );
      });

      return started;
    },

    // asks nixie health over and over, as a deployment does, from the moment the host socket opens
    // until nixie runs, and gives each exit code it saw
    readExitsUntilRunning: async (args: readonly string[]) => {
      const codes = new Set<number>();

      await waitFor(() => {
        invariant(existsSync(`${dataPath}.host.sock`), 'the host socket is not open yet');
      });

      while (!parseLogLines(lines.join('\n')).some((line) => line.event === 'nixie.running')) {
        const code = await run(['health', ...args], {}, { print: () => {} });

        codes.add(code);
      }

      return [...codes];
    },

    // holds the store's writer lock, as a restore does while it runs
    holdWriterLock: () => {
      const lock = openWriterLock(dataPath);

      invariant(lock.kind === 'held', `the writer lock was not taken: ${lock.kind}`);

      const held = { isHeld: true };

      const release = () => {
        if (held.isHeld) {
          held.isHeld = false;

          lock.release();
        }
      };

      stack.defer(release);

      return { release };
    },

    // tries to connect to a port of this machine
    connect: (port: number): Promise<string> => {
      const answered = Promise.withResolvers<string>();
      const socket = createConnection({ host: '127.0.0.1', port });

      socket.once('connect', () => {
        socket.destroy();
        answered.resolve('connected');
      });

      socket.once('error', (error) => {
        answered.resolve(String(Reflect.get(error, 'code')));
      });

      return answered.promise;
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
        { dataPath, rootKeyPath, homeZone: 'UTC' },
        {
          clock: systemClock,
          ids: systemIDs,
          log: throwHookFailure,
        },
      );

      invariant(started.kind === 'started', 'the host did not start');

      stack.defer(async () => {
        await started.nixie.stop({ graceMs: 0 });
      });

      const files = ['', '-wal', '-shm'].map((suffix) => ({
        path: `${dataPath}${suffix}`,
        bytes: readFileSync(`${dataPath}${suffix}`),
      }));

      await started.nixie.stop({ graceMs: 0 });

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

    // installs the store as a release without the files' last migration would, so the next start
    // upgrades it; an install stores no file, so it runs without that migration
    installOneMigrationBehind: async () => {
      const key = openRootKeyRing(rootKeyPath);

      invariant(key.kind === 'opened', 'the root key did not open');
      writeFileSync(dataPath, '');

      const opened = await openSqliteStore(dataPath, {
        log: throwHookFailure,
      });

      invariant(opened.kind === 'opened', 'the store did not open');

      const inner = opened.store;

      const created = await createNixieInstallation(
        {
          ...inner,
          runMigrations: (owners, atMs) =>
            inner.runMigrations(
              owners.map((owner) =>
                owner.name === 'files'
                  ? { ...owner, migrations: owner.migrations.slice(0, -1) }
                  : owner,
              ),
              atMs,
            ),
        },
        key.keyRing,
        { homeZone: 'UTC', clock: systemClock, ids: systemIDs, log: () => {} },
      );

      invariant(created.kind === 'created', `the store did not install: ${created.kind}`);
    },

    // records a version of the reminders projection that only a later release has
    writeNewerVersion: async () => {
      const opened = await openSqliteStore(dataPath, {
        log: throwHookFailure,
      });

      invariant(opened.kind === 'opened', 'the installed store did not open');

      await seedRecordedVersion(opened.store, 'reminders', 900);

      await opened.store.close();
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
        const serving = findServingURL(lines);

        invariant(serving !== null, `nixie does not serve yet: ${lines.join('\n')}`);

        return serving;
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
        enrolDevice: async (command = ['enrol-code']) => {
          await run(command);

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

    // a model whose sandboxes run on a test impd
    startFakeModel: async () => {
      const imp = await startHostImpd();

      const ports: Pick<CommandIO, 'openRuntime'> = {
        openRuntime: (_settings, images) =>
          startImpRuntime({
            port: imp.port,
            images: Object.values(images).filter((image) => image !== null),
          }),
      };

      // the name of each image that impd was asked to add
      const readImageAdds = () =>
        imp.impd.calls
          .filter((call) => call.procedure === 'images/add')
          .map((call) => z.object({ name: z.string() }).parse(call.input).name);

      // the name of each image that impd holds, past its own builder image
      const readHeldImages = async () => {
        const images = await imp.port.listImages();

        return images
          .map((image) => image.name)
          .filter((name) => name !== 'imp-builder')
          .toSorted();
      };

      return { impd: imp.impd, ports, readImageAdds, readHeldImages };
    },

    startFilesHost,

    // keeps a picture in the files folder as a message of yours does, and stops nixie again
    writeKeptFile: async (filesDir: string) => {
      const nixie = await startFilesHost(filesDir);
      const picture = await encodeTestPicture({ width: 4, height: 3 }, 'png');

      const made = await nixie.you.actByName('files.upload', {
        mediaType: 'image/png',
        bytes: picture.length,
      });

      invariant(made.kind === 'done', `the upload ended ${JSON.stringify(made)}`);

      const fileID = z.object({ file: z.string() }).parse(made.value).file;

      await nixie.files.writeUpload(fileID, { name: 'beans.png', bytes: picture });

      const posted = await nixie.you.act('conversation.post', {
        text: 'the beans',
        files: [fileID],
      });

      invariant(posted.kind === 'done', `the post ended ${JSON.stringify(posted)}`);

      await nixie.stop({ graceMs: 0 });

      return { fileID, messageID: posted.value.messageID };
    },

    // opens the store as a new host would, and closes it again, so a store left locked shows
    reopenStore: async () => {
      const opened = await openSqliteStore(dataPath, {
        log: throwHookFailure,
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
  ['rules followed by nothing', ['rules']],
  ['rules followed by a word it does not know', ['rules', 'grow']],
  ['a listing followed by another argument', ['rules', 'list', 'now']],
  ['an approval that names no card', ['proposals', 'approve']],
  ['an approval with a reason', ['proposals', 'approve', 'qst_beans', '--reason', 'Yes.']],
  ['a rejection with an empty reason', ['proposals', 'reject', 'qst_beans', '--reason', '']],
  ['an end that names no mandate', ['mandates', 'end']],
  ['an approval of a mandate', ['mandates', 'approve', 'man_beans']],
  ['a forget that names no version', ['memory-forget', 'mem_beans']],
  ['a reset of everything', ['reset', '--yes']],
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
    line: `refused exists: a file is already at ${ctx.dataPath}. If nixie already runs from this path, keep using that installation. To start an existing store, run nixie start with its original root key. For a fresh install, keep the file and choose a new path`,
  });
});

test('it refuses to start a store nobody installed, and says to install first', async () => {
  const ctx = setupTest();

  const code = await ctx.run(['start']);

  expect({ code, lines: ctx.readLog() }).toStrictEqual({
    code: 1,
    lines: [
      {
        event: 'nixie.start_refused',
        level: 'error',
        reason: 'not-installed',
        detail: `no store at ${ctx.dataPath}; run the install first`,
      },
    ],
  });
});

test('it starts and stops an installed store with no server when NIXIE_PORT is unset', async () => {
  const ctx = setupTest();

  await ctx.run(['install']);

  const code = await ctx.run(['start']);

  expect({ code, lines: ctx.readLog() }).toStrictEqual({
    code: 0,
    lines: [{ event: 'nixie.running', dataPath: ctx.dataPath }, { event: 'nixie.stopped' }],
  });
});

test('it keeps the whole upgrade snapshot beside the data file after a good start', async () => {
  const ctx = setupTest();

  await ctx.installOneMigrationBehind();

  const code = await ctx.run(['start']);

  expect({ code, lines: ctx.readLog(), copies: ctx.readUpgradeCopies() }).toStrictEqual({
    code: 0,
    lines: [{ event: 'nixie.running', dataPath: ctx.dataPath }, { event: 'nixie.stopped' }],
    copies: [
      { name: expect.stringMatching(/^nixie\.db\.schema-\d+$/u), files: ['keys.db', 'nixie.db'] },
    ],
  });
});

test('it holds a store put back from its upgrade copy once nixie has written since the copy', async () => {
  const ctx = setupTest();

  await ctx.installOneMigrationBehind();
  await ctx.run(['start']);

  const [copy] = ctx.readUpgradeCopies();

  invariant(copy !== undefined, 'the upgrade left no copy');

  const code = await ctx.run(['restore', '--from', join(ctx.folder, copy.name), '--yes']);

  expect({ code, line: ctx.lines.at(-1) }).toStrictEqual({
    code: 0,
    line: expect.stringMatching(
      /; nixie starts held, and runs its work again once you resume it$/u,
    ),
  });
});

test('it refuses a store that a newer release wrote, changes nothing, and says which release to start', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();
  await ctx.writeNewerVersion();

  const code = await ctx.run(['start']);

  expect({ code, lines: ctx.readLog(), copies: ctx.readUpgradeCopies() }).toStrictEqual({
    code: 1,
    lines: [
      {
        event: 'nixie.start_refused',
        level: 'error',
        reason: 'newer-store',
        detail: expect.stringMatching(
          /^a newer release wrote this store: it holds version 900 of reminders\.\w+, and this release has version \d+$/u,
        ),
        wayBack:
          'Nothing in the store was changed. Start the release that wrote it, or a later one.',
      },
    ],
    copies: [],
  });
});

test('it reports cleanup pending and exits 1 when a reader blocks the scrub until stop', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();
  await ctx.leaveStoreLog();

  ctx.holdRead();

  const started = await ctx.startRunning();

  const warning = {
    event: 'kernel.worker_failed',
    level: 'warn',
    worker: 'kernel.scrub',
    error: 'Error',
  };

  await waitFor(() => {
    expect(ctx.readLog()).toContainEqual(expect.objectContaining({ worker: 'kernel.scrub' }));
  });

  const code = await started.stop();

  expect({
    code,
    lines: ctx.readLog().toSorted((left, right) => left.event.localeCompare(right.event)),
  }).toStrictEqual({
    code: 1,
    lines: [
      { event: 'kernel.stop_failed', level: 'error', step: 'scrub', error: 'Error' },
      warning,
      { event: 'nixie.running', dataPath: ctx.dataPath },
      { event: 'nixie.stopped' },
    ],
  });
});

test('it takes no flag at a start, such as one that names a network', async () => {
  const ctx = setupTest();

  const code = await ctx.run(['start', '--open-network', 'http://127.0.0.1:9']);

  expect({ code, line: ctx.lines.at(-1) }).toStrictEqual({
    code: 2,
    line: expect.stringMatching(/^usage: /u),
  });
});

test('it refuses a start whose sandbox settings are incomplete, before it opens the store', async () => {
  const ctx = setupTest();

  const code = await ctx.run(['start'], { NIXIE_IMPD_URL: 'http://127.0.0.1:9' });

  expect({ code, line: ctx.lines.at(-1) }).toStrictEqual({
    code: 1,
    line: 'refused model: a sandbox host needs all of NIXIE_IMPD_URL, NIXIE_IMPD_TOKEN_PATH, NIXIE_MODEL_IMAGE, so set NIXIE_IMPD_TOKEN_PATH, NIXIE_MODEL_IMAGE too',
  });
});

test('it refuses NIXIE_WAKE_AFTER without a model, with the usage line', async () => {
  const ctx = setupTest();

  const code = await ctx.run(['start'], { NIXIE_WAKE_AFTER: '15m' });

  expect({ code, line: ctx.lines.at(-1) }).toStrictEqual({
    code: 2,
    line: expect.stringMatching(
      /^usage: .*; NIXIE_WAKE_AFTER wakes the model, so set NIXIE_IMPD_URL, NIXIE_IMPD_TOKEN_PATH and NIXIE_MODEL_IMAGE too, or unset NIXIE_WAKE_AFTER$/u,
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

    const code = await ctx.run(['start'], { NIXIE_WAKE_AFTER: wakeAfter });

    expect({ code, lines: ctx.lines }).toStrictEqual({
      code: 1,
      lines: [
        'refused bad-setting: NIXIE_WAKE_AFTER must be a duration such as 500ms, 5s, 10m or 24h',
      ],
    });
  },
);

test("it names the notebook's limits and their defaults in the usage line", async () => {
  const ctx = setupTest();

  const code = await ctx.run(['grow']);

  expect({ code, lines: ctx.lines }).toStrictEqual({
    code: 2,
    lines: [
      expect.stringMatching(
        /; NIXIE_NOTEBOOK_MAX_NOTES \(default 250\) sets how many notes the notebook holds, and NIXIE_NOTEBOOK_NOTE_CHARS \(default 50000\) the most characters of one;/u,
      ),
    ],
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

test('it refuses an owner zone that is not an IANA time zone with exit code 1', async () => {
  const ctx = setupTest();

  const code = await ctx.run(['install'], { NIXIE_OWNER_ZONE: 'Garden/Shed' });

  expect({ code, lines: ctx.lines }).toStrictEqual({
    code: 1,
    lines: [
      'refused bad-setting: NIXIE_OWNER_ZONE must be an IANA time zone, such as Australia/Sydney',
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

test('it names each command with its flags in the usage line', async () => {
  const ctx = setupTest();

  await ctx.run([]);

  expect(ctx.lines).toStrictEqual([
    expect.stringMatching(
      /^usage: nixie install \| nixie start \| nixie enrol-code \[screen\] \| nixie check-encoder \| nixie backup --to <folder> \| nixie restore --from <folder> --yes \| nixie export --to <file> \| nixie places list \| nixie places mark-known <place> \[--name <name>\] \| nixie places unmark <place ID> \| nixie health \[--live\] \| nixie rules list \| nixie proposals list \| nixie proposals approve <id> \| nixie proposals reject <id> \[--reason <text>\] \| nixie mandates list \| nixie mandates end <id> \| nixie spending \[--charges <tool> \[--period day\|week\|month\]\] \| nixie sessions \| nixie session-label <session_id> <label> \| nixie passkeys \[revoke <passkey_id>\] \| nixie memory-show <item ID> \| nixie memory-edit <item ID>@<version> --text <text> \| nixie memory-retire <item ID>@<version> \| nixie memory-restore <item ID>@<version> \| nixie memory-forget <item ID>@<version> \| nixie memory-pin <item ID> \| nixie memory-unpin <item ID> \| nixie reset --only memories --yes \| nixie sandbox-manifest \| nixie pause \| nixie resume \| nixie recovery \| nixie task-pause <id> \| nixie task-resume <id> \| nixie task-interrupt <id> \| nixie task-stop <id>, with [^;]+ names; to serve the API and web client, /u,
    ),
  ]);
});

test('it forgets every fact of a running nixie, and says that it can read none with an ID it does not have', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();
  await ctx.startRunning();

  const codes = [
    await ctx.run(
      ['reset', '--only', 'memories', '--yes'],
      {},
      {
        stopRequested: new Promise<void>(() => {}),
      },
    ),
    await ctx.run(['memory-show', 'mem_none']),
  ];

  expect({ codes, lines: ctx.lines.slice(1) }).toStrictEqual({
    codes: [0, 1],
    lines: [
      "nixie forgot 0 facts. Backups you've already made keep them until you delete them. Copies in messages, replies, notes and summaries stay. The model provider keeps anything nixie already sent it.",
      expect.stringMatching(/^refused \S+: .*mem_none/u),
    ],
  });
});

test('it prints the rules, the cards and the mandates of a running nixie', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();
  await ctx.startRunning();

  const codes = [
    await ctx.run(['rules', 'list']),
    await ctx.run(['proposals', 'list']),
    await ctx.run(['mandates', 'list']),
    await ctx.run(['proposals', 'approve', 'qst_none']),
  ];

  expect({ codes, lines: ctx.lines.slice(1) }).toStrictEqual({
    codes: [0, 0, 0, 1],
    lines: [
      expect.stringMatching(/^\[\{.*"name":"allow-host-approvals".*\}\]$/u),
      '[]',
      '[]',
      'refused unknown: no card that waits has the ID qst_none; list them with nixie proposals list',
    ],
  });
});

test('it reads the task that a running nixie is told to interrupt, and says that there is none', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();
  await ctx.startRunning();

  const code = await ctx.run(['task-interrupt', 'pea-task']);

  expect({ code, lines: ctx.lines.slice(1) }).toStrictEqual({
    code: 1,
    lines: ['refused: There is no task with that ID.'],
  });
});

test('it backs up a running nixie through its host, which says how long the copy took', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();
  await ctx.startRunning();

  const saved = join(ctx.folder, 'saved');

  const code = await ctx.run(['backup', '--to', saved]);

  expect({ code, lines: ctx.lines.slice(1), files: ctx.readFiles('saved') }).toStrictEqual({
    code: 0,
    lines: [
      expect.stringMatching(/"event":"nixie\.backed_up","copyID":"[^"]+","copyMs":\d+\}$/u),
      expect.stringMatching(/^backed up .*nixie\.db into .*saved; the copy took \d+ ms$/u),
      expect.stringMatching(/^the backup holds no root key/u),
    ],
    files: ['keys.db', 'nixie.db'],
  });
});

test('it prints what nixie spent as one JSON line, and the charges of one tool', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();
  await ctx.startRunning();

  const printed: string[] = [];

  const print = (line: string) => {
    printed.push(line);
  };

  const codes = [
    await ctx.run(['spending'], {}, { print }),
    await ctx.run(['spending', '--charges', 'web.search', '--period', 'month'], {}, { print }),
    await ctx.run(['spending', '--charges', 'stall.search'], {}, { print }),
  ];

  expect({ codes, printed }).toStrictEqual({
    codes: [0, 0, 1],
    printed: [
      expect.stringMatching(
        /^\{"day":"\d{4}-\d{2}-\d{2}","dayEndsInMs":\d+,"tools":\[\{"tool":"web\.search",.*\}$/u,
      ),
      expect.stringMatching(/^\{.*"charges":\[\].*\}$/u),
      expect.stringMatching(/^refused: .*It has web\.search, images\.draw/u),
    ],
  });
});

test("it runs none of the user's own operations for a caller of the host socket", async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();
  await ctx.startRunning();

  const asked = await requestAction(
    ctx.socketPath,
    fetch,
    { operation: 'conversation.post', input: { text: 'Water the peas.' } },
    5000,
  );

  expect(asked).toStrictEqual({ kind: 'failed', detail: 'this nixie has no such command' });
});

test('it lets no other user open the host socket, which hands out sign-in codes, even when new files are open to all', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();

  const previousUmask = process.umask(0);

  onTestFinished(() => {
    process.umask(previousUmask);
  });

  await ctx.startRunning();

  expect(statSync(ctx.socketPath).mode & 0o777).toBe(0o600);
});

test("it refuses a host backup into a relative folder, so the host's working folder never decides where it goes", async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();
  await ctx.startRunning();

  const answer = await requestBackup(ctx.socketPath, fetch, 'saved', 60_000);

  expect({ answer }).toStrictEqual({
    answer: {
      kind: 'refused',
      reason: 'not-absolute',
      detail: 'saved is not an absolute path; name the folder by its absolute path',
    },
  });
});

test('it lists the browsers of a running nixie as JSON, and renames one by its session ID', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();

  const served = await ctx.startServed();
  const device = await served.enrolDevice();
  const renamed = await ctx.run(['session-label', device.sessionID, 'Hall', 'tablet']);

  const renamedLine = ctx.lines.at(-1);

  const listed = await ctx.run(['sessions']);

  const sessions: unknown = JSON.parse(ctx.lines.at(-1) ?? '');

  expect({ renamed, renamedLine, listed, sessions }).toStrictEqual({
    renamed: 0,
    renamedLine: JSON.stringify({ sessionID: device.sessionID, label: 'Hall tablet' }),
    listed: 0,
    sessions: [
      {
        sessionID: device.sessionID,
        sessionKind: 'app',
        deviceName: 'Hall tablet',
        createdAtMs: expect.any(Number),
        lastUsedAtMs: expect.any(Number),
        issuedOn: null,
        lock: 'open',
      },
    ],
  });
});

test('it signs a wall screen in with the code that nixie enrol-code screen prints', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();

  const served = await ctx.startServed();
  const screen = await served.enrolDevice(['enrol-code', 'screen']);

  const printed = ctx.lines.at(-1);

  const current = await screen.client.session.current({});

  expect({ printed, sessionKind: current.sessionKind }).toStrictEqual({
    printed: expect.stringMatching(/^enrolment code \S+, works once until \S+Z$/u),
    sessionKind: 'screen',
  });
});

test.each([[['enrol-code', 'camera']], [['enrol-code', 'screen', 'camera']], [['enrol-code', '']]])(
  'it says how to ask for a code when it reads %j',
  async (argv) => {
    const ctx = setupTest();

    const code = await ctx.run(argv);

    expect({ code, lines: ctx.lines }).toStrictEqual({
      code: 2,
      lines: ['nixie enrol-code takes no argument, or the word screen'],
    });
  },
);

test('it refuses a code for a wall screen when no nixie runs', async () => {
  const ctx = setupTest();

  const code = await ctx.run(['enrol-code', 'screen']);

  expect({ code, lines: ctx.lines }).toStrictEqual({
    code: 1,
    lines: [
      `refused not-running: no nixie answers at ${ctx.dataPath}.host.sock; run nixie start first`,
    ],
  });
});

test('it lists no passkey of a new nixie, and removes none it does not hold', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();
  await ctx.startRunning();

  const listed = await ctx.run(['passkeys']);
  const revoked = await ctx.run(['passkeys', 'revoke', 'missing']);

  expect({ listed, revoked, lines: ctx.lines.slice(-2) }).toStrictEqual({
    listed: 0,
    revoked: 1,
    lines: ['[]', 'refused: No passkey has that ID.'],
  });
});

// The host's own capability holds the first one, and no command names it. It holds neither of the
// next two. The last name is one that a command does run, spelt another way.
test.each(['devices.sign-out-all', 'devices.revoke', 'rules.change', 'devices.list '])(
  'it refuses %p by name over the host socket, and changes nothing',
  async (operation) => {
    const ctx = setupTest();

    await ctx.writeInstalledStore();

    const served = await ctx.startServed();
    const device = await served.enrolDevice();

    const refused = await requestAction(
      ctx.socketPath,
      fetch,
      { operation, input: { sessionID: device.sessionID } },
      5000,
    );

    await ctx.run(['sessions']);

    const sessions: unknown = JSON.parse(ctx.lines.at(-1) ?? '');

    expect({ refused, sessions }).toStrictEqual({
      refused: { kind: 'failed', detail: 'this nixie has no such command' },
      sessions: [expect.objectContaining({ sessionID: device.sessionID })],
    });
  },
);

test('it lists the browsers when a setting is refused, because you may need them to get back in', async () => {
  const ctx = setupTest();

  const code = await ctx.run(['sessions'], { NIXIE_OWNER_ZONE: 'Shed/Upper' });

  expect({ code, line: ctx.lines.at(-1) }).toStrictEqual({
    code: 1,
    line: `refused not-running: no nixie answers at ${ctx.socketPath}; run nixie start first`,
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

      // one more once nixie has made its key for notifications, as it starts
      expect.stringMatching(
        /^[01] texts are left out, because they hold a secret or may hold one\.$/u,
      ),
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

test('it refuses to export into the files folder, which every backup copies', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();

  const filesDir = ctx.writeFilesFolder('kept-files', {});

  await ctx.startRunning({ NIXIE_FILES_DIR: filesDir });

  const code = await ctx.run(['export', '--to', join(filesDir, 'log.db')]);

  expect({ code, line: ctx.lines.at(-1), names: ctx.readFiles('kept-files') }).toStrictEqual({
    code: 1,
    line: expect.stringMatching(/^refused path-reserved: .*log\.db is in .*kept-files, /u),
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

test('it backs up a stopped nixie by opening the store', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();

  const saved = join(ctx.folder, 'saved');

  const code = await ctx.run(['backup', '--to', saved]);

  expect({
    code,
    lines: ctx.lines,
    files: ctx.readFiles('saved'),
  }).toStrictEqual({
    code: 0,
    lines: [
      expect.stringMatching(/^backed up .*nixie\.db into .*saved; the copy took \d+ ms$/u),
      'the backup holds no root key, and opens only with the one nixie reads now: keep a copy of the root key file somewhere safe, apart from the backup',
    ],
    files: ['keys.db', 'nixie.db'],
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

test('it starts with the backup settings of an earlier release, warns first that scheduled backups stopped, and backs up beside the old sets', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();

  const shared = ctx.writeFilesFolder('shared', {});

  ctx.writeFilesFolder('shared/000000000041', { complete: '' });

  await ctx.startRunning({ NIXIE_BACKUP_DIR: shared, NIXIE_BACKUP_EVERY: '30m' });

  const code = await ctx.run(['backup', '--to', join(shared, 'nightly')]);

  const hint = expect.stringMatching(
    /^scheduled backups have stopped, .*: set up a job in your deployment that uses nixie backup --to <folder> /u,
  );

  expect({
    code,
    warned: ctx.readLog().slice(0, 2),
    files: ctx.readFiles('shared').toSorted(),
  }).toMatchObject({
    code: 0,
    warned: [
      { level: 'warn', event: 'config.unknown_key', key: 'NIXIE_BACKUP_DIR', hint },
      { level: 'warn', event: 'config.unknown_key', key: 'NIXIE_BACKUP_EVERY', hint },
    ],
    files: ['000000000041', 'nightly'],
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
    line: ctx.readLog().at(1),
    copied: ctx.readTexts(join('saved', 'files')),
  }).toStrictEqual({
    code: 0,
    line: {
      event: 'nixie.backed_up',
      copyID: expect.any(String),
      copyMs: expect.any(Number),
    },
    copied: { 'b7e3c1a0-file': 'a picture of the beans' },
  });
});

test('it refuses to start when the root key file sits in the files folder', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();

  const filesDir = ctx.writeFilesFolder('kept-files', {});

  renameSync(ctx.rootKeyPath, join(filesDir, 'root.key'));

  const code = await ctx.run(['start'], {
    NIXIE_FILES_DIR: filesDir,
    NIXIE_ROOT_KEY_PATH: join(filesDir, 'root.key'),
  });

  expect({ code, log: ctx.readLog() }).toMatchObject({
    code: 1,
    log: [{ event: 'nixie.start_refused', reason: 'root-key-in-folder' }],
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

test('it refuses a backup of a stopped nixie with a files folder while NIXIE_ROOT_KEY_PATH is unset, and writes no backup', async () => {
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
    made: ['saved', 'saved.partial'].filter((name) => existsSync(join(ctx.folder, name))),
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

test('it refuses a backup of a stopped nixie with a files folder when NIXIE_ROOT_KEY_PATH names no file, and writes no backup', async () => {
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
    made: ['saved', 'saved.partial'].filter((name) => existsSync(join(ctx.folder, name))),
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

test('it refuses a backup of a stopped nixie with a files folder when NIXIE_ROOT_KEY_PATH names a folder, and writes no backup', async () => {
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
    made: ['saved', 'saved.partial'].filter((name) => existsSync(join(ctx.folder, name))),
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

test('it refuses a backup when NIXIE_FILES_DIR names a folder that does not exist, and writes no backup', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();

  const code = await ctx.run(['backup', '--to', join(ctx.folder, 'saved')], {
    NIXIE_FILES_DIR: join(ctx.folder, 'kept-files'),
  });

  expect({
    code,
    lines: ctx.lines,
    made: ['saved', 'saved.partial', 'saved.partial.partial'].filter((name) =>
      existsSync(join(ctx.folder, name)),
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

test('it refuses a backup when NIXIE_FILES_DIR names a file, and writes no backup', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();

  writeFileSync(join(ctx.folder, 'kept-files'), 'a note where the folder should be');

  const code = await ctx.run(['backup', '--to', join(ctx.folder, 'saved')], {
    NIXIE_FILES_DIR: join(ctx.folder, 'kept-files'),
  });

  expect({
    code,
    lines: ctx.lines,
    made: ['saved', 'saved.partial', 'saved.partial.partial'].filter((name) =>
      existsSync(join(ctx.folder, name)),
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
  'it refuses a backup into %s, a name nixie keeps for itself, and makes no folder',
  async (name) => {
    const ctx = setupTest();

    await ctx.writeInstalledStore();

    const code = await ctx.run(['backup', '--to', join(ctx.folder, name)]);

    expect({
      code,
      lines: ctx.lines,
      isMade: existsSync(join(ctx.folder, name)),
    }).toStrictEqual({
      code: 1,
      lines: [
        expect.stringMatching(
          /^refused folder-reserved: .* is a name nixie keeps for itself; name another folder$/u,
        ),
      ],
      isMade: false,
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
    lines: [`refused not-installed: no store at ${ctx.dataPath}; run the install first`],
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
        /^refused store-locked: .* is locked by a nixie that did not answer at .*, by a restore, or by another program, such as a database tool; try again once it has ended$/u,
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
        /^warning: the restore replaces the store at .* and what nixie wrote since the backup is lost; anything you forgot after the backup can come back/u,
      ),
      expect.stringMatching(
        /^refused unconfirmed: to restore, run nixie restore --from .*saved --yes$/u,
      ),
    ],
    folder: before,
  });
});

test('it says that no store is there to replace and that what you forgot can come back, before it asks for --yes, and without it changes nothing', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();
  await ctx.run(['backup', '--to', join(ctx.folder, 'saved')]);

  rmSync(ctx.dataPath);

  const before = ctx.readFolder();

  const code = await ctx.run(['restore', '--from', join(ctx.folder, 'saved')]);

  expect({ code, lines: ctx.lines.slice(2), folder: ctx.readFolder() }).toStrictEqual({
    code: 2,
    lines: [
      `warning: there is no store at ${ctx.dataPath}, so the restore replaces nothing; anything you forgot after the backup can come back`,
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

test('it preserves an existing files folder at the old restore staging path', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();

  const source = ctx.writeFilesFolder('kept-files', { 'fle-saved': 'a saved picture' });
  const destination = ctx.writeFilesFolder('nixie.db.restoring', { sentinel: 'keep this file' });
  const saved = join(ctx.folder, 'saved');

  const backedUp = await ctx.run(['backup', '--to', saved], { NIXIE_FILES_DIR: source });

  invariant(backedUp === 0, 'the backup did not complete');

  const code = await ctx.run(['restore', '--from', saved, '--yes'], {
    NIXIE_FILES_DIR: destination,
  });

  expect({ code, files: ctx.readTexts('nixie.db.restoring') }).toStrictEqual({
    code: 0,
    files: { 'fle-saved': 'a saved picture', sentinel: 'keep this file' },
  });
});

test('it restores a saved file forgotten after the backup over the live store', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();

  const filesDir = ctx.writeFilesFolder('kept-files', {});

  const kept = await ctx.writeKeptFile(filesDir);

  await ctx.run(['backup', '--to', join(ctx.folder, 'saved')], { NIXIE_FILES_DIR: filesDir });

  const forgetting = await ctx.startFilesHost(filesDir);

  await forgetting.you.act('kernel.forget', { subject: { type: 'files.file', id: kept.fileID } });
  await forgetting.stop({ graceMs: 0 });

  await ctx.run(['restore', '--from', join(ctx.folder, 'saved'), '--yes'], {
    NIXIE_FILES_DIR: filesDir,
  });

  const restoredBytes = ctx.readFiles('kept-files');

  const restored = await ctx.startFilesHost(filesDir);
  const opened = await restored.you.actByName('files.open', { file: kept.fileID });

  expect({ restoredBytes, opened }).toMatchObject({
    restoredBytes: [kept.fileID],
    opened: {
      kind: 'done',
      value: { name: 'beans.png', mediaType: 'image/png', bytes: expect.any(Number) },
    },
  });
});

test.each([
  { lost: 'attachment', missing: 1, target: 'a fresh store', hasStore: false },
  { lost: 'last byte of an attachment', missing: 1, target: 'a fresh store', hasStore: false },
  { lost: 'files folder', missing: 2, target: 'a fresh store', hasStore: false },
  { lost: 'files folder', missing: 2, target: 'an existing store', hasStore: true },
])('it refuses to restore a backup that lost its $lost to $target', async (row) => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();

  const filesDir = join(ctx.folder, 'kept-files');

  const kept = await ctx.writeKeptFile(filesDir);

  await ctx.writeKeptFile(filesDir);

  const saved = join(ctx.folder, 'saved');

  const backupCode = await ctx.run(['backup', '--to', saved], { NIXIE_FILES_DIR: filesDir });

  invariant(backupCode === 0, 'the backup did not complete');

  const backedUpFile = join(saved, 'files', kept.fileID);

  if (row.lost === 'last byte of an attachment') {
    writeFileSync(backedUpFile, readFileSync(backedUpFile).subarray(0, -1));
  } else {
    const lostPath = row.lost === 'attachment' ? backedUpFile : join(saved, 'files');

    rmSync(lostPath, { recursive: true });
  }

  const trial = join(ctx.folder, 'trial');

  mkdirSync(trial);

  const targetFolder = row.hasStore ? ctx.folder : trial;
  const trialData = join(targetFolder, 'nixie.db');
  const before = readFileSync(ctx.dataPath);

  const code = await ctx.run(['restore', '--from', saved, '--yes'], {
    NIXIE_DATA_PATH: trialData,
    NIXIE_FILES_DIR: join(trial, 'files'),
  });

  expect({
    code,
    line: ctx.lines.at(-1),
    hasStore: existsSync(trialData),
    isOriginalKept: readFileSync(ctx.dataPath).equals(before),
    hasFilesFolder: existsSync(join(trial, 'files')),
    staging: readdirSync(targetFolder).filter((name) => name.startsWith('nixie.db.restoring')),
  }).toStrictEqual({
    code: 1,
    line: expect.stringContaining(
      `refused files-missing: the restore from ${saved} would lack ${String(row.missing)} of the 2 files`,
    ),
    hasStore: row.hasStore,
    isOriginalKept: true,
    hasFilesFolder: false,
    staging: [],
  });
});

test('it refuses to replace the store when a required destination attachment is truncated', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();

  const source = join(ctx.folder, 'kept-files');

  const kept = await ctx.writeKeptFile(source);
  const other = await ctx.writeKeptFile(source);

  const saved = join(ctx.folder, 'saved');

  const backupCode = await ctx.run(['backup', '--to', saved], { NIXIE_FILES_DIR: source });

  invariant(backupCode === 0, 'the backup did not complete');

  const destination = ctx.writeFilesFolder('restore-files', { [kept.fileID]: '' });
  const before = readFileSync(ctx.dataPath);

  const code = await ctx.run(['restore', '--from', saved, '--yes'], {
    NIXIE_FILES_DIR: destination,
  });

  expect({
    code,
    line: ctx.lines.at(-1),
    storeKept: readFileSync(ctx.dataPath).equals(before),
    existing: readFileSync(join(destination, kept.fileID)).byteLength,
    copiedOther: existsSync(join(destination, other.fileID)),
  }).toStrictEqual({
    code: 1,
    line: expect.stringMatching(/^refused files-missing:/u),
    storeKept: true,
    existing: 0,
    copiedOther: false,
  });
});

test('it refuses an incomplete backup renamed to match the local upgrade copy path', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();

  const filesDir = join(ctx.folder, 'kept-files');

  await ctx.writeKeptFile(filesDir);

  const saved = join(ctx.folder, 'saved');

  const backedUp = await ctx.run(['backup', '--to', saved], { NIXIE_FILES_DIR: filesDir });

  invariant(backedUp === 0, 'the backup did not complete');
  rmSync(join(saved, 'files'), { recursive: true });

  const opened = await openSqliteStore(ctx.dataPath, { log: throwHookFailure });

  invariant(opened.kind === 'opened', 'the store did not open');

  let ran: number;

  try {
    const revisions = await opened.store.readMigrations([]);

    ran = revisions.ran;
  } finally {
    await opened.store.close();
  }

  const renamed = `${ctx.dataPath}.schema-${String(ran)}`;

  renameSync(saved, renamed);

  const destination = ctx.writeFilesFolder('restore-files', { sentinel: 'keep this file' });
  const before = readFileSync(ctx.dataPath);

  const code = await ctx.run(['restore', '--from', renamed, '--yes'], {
    NIXIE_FILES_DIR: destination,
  });

  expect({
    code,
    line: ctx.lines.at(-1),
    isOriginalKept: readFileSync(ctx.dataPath).equals(before),
    files: ctx.readTexts('restore-files'),
  }).toStrictEqual({
    code: 1,
    line: expect.stringContaining(
      `refused files-missing: the restore from ${renamed} would lack 1 of the 1 files`,
    ),
    isOriginalKept: true,
    files: { sentinel: 'keep this file' },
  });
});

test('it restores a local upgrade copy after a file it names was forgotten', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();

  const filesDir = join(ctx.folder, 'kept-files');

  const kept = await ctx.writeKeptFile(filesDir);
  const opened = await openSqliteStore(ctx.dataPath, { log: throwHookFailure });

  invariant(opened.kind === 'opened', 'the store did not open');

  try {
    const refused = await createUpgradeCopy(opened.store, {
      dataPath: ctx.dataPath,
      clock: systemClock,
      ids: systemIDs,
      log: throwHookFailure,
    }).before();

    invariant(refused === null, 'the upgrade copy was refused');
  } finally {
    await opened.store.close();
  }

  const [copy] = ctx.readUpgradeCopies();

  invariant(copy !== undefined, 'the upgrade left no copy');

  const forgetting = await ctx.startFilesHost(filesDir);

  const forgotten = await forgetting.you.act('kernel.forget', {
    subject: { type: 'files.file', id: kept.fileID },
  });

  invariant(forgotten.kind === 'done', 'the file was not forgotten');

  await waitFor(() => {
    invariant(!existsSync(join(filesDir, kept.fileID)), 'the forgotten file still exists');
  });

  await forgetting.stop({ graceMs: 0 });

  invariant(!existsSync(`${ctx.dataPath}.upgrading`), 'the upgrade still has a pending mark');

  const code = await ctx.run(['restore', '--from', join(ctx.folder, copy.name), '--yes'], {
    NIXIE_FILES_DIR: filesDir,
  });

  expect({ code, line: ctx.lines.at(-1), files: ctx.readFiles('kept-files') }).toStrictEqual({
    code: 0,
    line: expect.stringMatching(/^restored .*; nixie starts held,/u),
    files: [],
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

test('it makes the files folder at its start, so a backup works before any file comes', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();
  await ctx.startRunning({ NIXIE_FILES_DIR: join(ctx.folder, 'kept-files') });

  const code = await ctx.run(['backup', '--to', join(ctx.folder, 'saved')]);

  expect({ code, files: ctx.readFiles('kept-files') }).toStrictEqual({ code: 0, files: [] });
});

test('it starts without making an empty files folder in place of one that is gone, and health says how to put the files back', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();

  const filesDir = join(ctx.folder, 'kept-files');

  await ctx.writeKeptFile(filesDir);

  rmSync(filesDir, { recursive: true });

  await ctx.startRunning({ NIXIE_FILES_DIR: filesDir });

  // Health says degraded too before its first look at the files.
  await waitFor(async () => {
    const printed: string[] = [];

    await ctx.run(
      ['health'],
      {},
      {
        print: (line) => {
          printed.push(line);
        },
      },
    );

    expect(JSON.parse(printed.at(-1) ?? '')).toStrictEqual({
      status: 'degraded',
      parts: expect.arrayContaining([
        {
          part: 'files',
          isReady: false,
          reason:
            "nixie can't find complete copies of 1 of the 1 files it keeps in the folder that NIXIE_FILES_DIR names; put that folder back, or fix the setting and start nixie again, or copy the files back from the files folder of a backup",
        },
      ]),
    });
  });

  expect(existsSync(filesDir)).toBeFalse();
});

test('it reports a truncated restored attachment in trial health', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();

  const source = join(ctx.folder, 'kept-files');

  const kept = await ctx.writeKeptFile(source);

  const saved = join(ctx.folder, 'saved');

  const backedUp = await ctx.run(['backup', '--to', saved], { NIXIE_FILES_DIR: source });

  invariant(backedUp === 0, 'the backup did not complete');

  const trial = join(ctx.folder, 'trial');
  const filesDir = join(trial, 'files');
  const env = { NIXIE_DATA_PATH: join(trial, 'nixie.db'), NIXIE_FILES_DIR: filesDir };

  mkdirSync(trial);

  const restored = await ctx.run(['restore', '--from', saved, '--yes'], env);

  invariant(restored === 0, 'the trial restore did not complete');

  const path = join(filesDir, kept.fileID);

  writeFileSync(path, readFileSync(path).subarray(0, -1));

  await ctx.startRunning(env);

  await waitFor(async () => {
    const code = await ctx.run(['health'], env);

    const report: unknown = JSON.parse(ctx.lines.at(-1) ?? 'null');

    expect({ code, report }).toMatchObject({
      code: 1,
      report: {
        parts: expect.arrayContaining([
          {
            part: 'files',
            isReady: false,
            reason: expect.stringContaining("can't find complete copies"),
          },
        ]),
      },
    });
  });
});

test('it refuses a live backup while the files folder lacks a file that nixie keeps, and leaves no backup', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();

  const filesDir = join(ctx.folder, 'kept-files');

  const kept = await ctx.writeKeptFile(filesDir);

  await ctx.writeKeptFile(filesDir);

  rmSync(join(filesDir, kept.fileID));

  await ctx.startRunning({ NIXIE_FILES_DIR: filesDir });

  const code = await ctx.run(['backup', '--to', join(ctx.folder, 'saved')]);

  expect({
    code,
    line: ctx.lines.at(-1),
    made: ['saved', 'saved.partial'].filter((name) => existsSync(join(ctx.folder, name))),
  }).toStrictEqual({
    code: 1,
    line: expect.stringMatching(
      /^refused files-missing: .*kept-files, which NIXIE_FILES_DIR names, lacks 1 of the 2 files that nixie keeps; if you forgot something while the backup ran, back up again; if you restored an older copy, forget again what you forgot after it; otherwise put the folder back or fix NIXIE_FILES_DIR, or copy the files back from the files folder of an older backup, then back up again$/u,
    ),
    made: [],
  });
});

test('it refuses a live backup while a kept attachment is truncated and leaves no backup', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();

  const filesDir = join(ctx.folder, 'kept-files');

  const kept = await ctx.writeKeptFile(filesDir);

  const path = join(filesDir, kept.fileID);

  writeFileSync(path, readFileSync(path).subarray(0, -1));

  await ctx.startRunning({ NIXIE_FILES_DIR: filesDir });

  const saved = join(ctx.folder, 'saved');

  const code = await ctx.run(['backup', '--to', saved]);

  expect({
    code,
    line: ctx.lines.at(-1),
    backup: existsSync(saved),
    partial: existsSync(`${saved}.partial`),
  }).toStrictEqual({
    code: 1,
    line: expect.stringMatching(/^refused files-missing:/u),
    backup: false,
    partial: false,
  });
});

test.each([
  {
    state: 'is empty',
    extraEnv: (filesDir: string) => ({ NIXIE_FILES_DIR: filesDir }),
    refusal:
      /^refused files-missing: .*kept-files, which NIXIE_FILES_DIR names, lacks 1 of the 1 files that nixie keeps; if you forgot something while the backup ran, back up again; if you restored an older copy, forget again what you forgot after it; otherwise put the folder back or fix NIXIE_FILES_DIR, or copy the files back from the files folder of an older backup, then back up again$/u,
  },
  {
    state: 'is not in NIXIE_FILES_DIR',
    extraEnv: () => ({}),
    refusal:
      /^refused files-missing: nixie keeps 1 files in a folder, and NIXIE_FILES_DIR is unset; set NIXIE_FILES_DIR to the folder nixie start keeps its files in, then back up again$/u,
  },
])(
  'it refuses a backup of a stopped nixie that keeps a file while its files folder $state, and leaves no backup',
  async (row) => {
    const ctx = setupTest();

    await ctx.writeInstalledStore();

    const filesDir = join(ctx.folder, 'kept-files');

    const kept = await ctx.writeKeptFile(filesDir);

    rmSync(join(filesDir, kept.fileID));

    const code = await ctx.run(
      ['backup', '--to', join(ctx.folder, 'saved')],
      row.extraEnv(filesDir),
    );

    expect({
      code,
      lines: ctx.lines,
      made: ['saved', 'saved.partial'].filter((name) => existsSync(join(ctx.folder, name))),
    }).toStrictEqual({
      code: 1,
      lines: [expect.stringMatching(row.refusal)],
      made: [],
    });
  },
);

test('it refuses to start when NIXIE_FILES_DIR names a file, and leaves the store free', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();

  writeFileSync(join(ctx.folder, 'kept-files'), 'a note');

  const code = await ctx.run(['start'], { NIXIE_FILES_DIR: join(ctx.folder, 'kept-files') });
  const saved = await ctx.run(['backup', '--to', join(ctx.folder, 'saved')]);

  expect({ code, reason: ctx.readLog()[0]?.['reason'], saved }).toStrictEqual({
    code: 1,
    reason: 'no-files-folder',
    saved: 0,
  });
});

test('it leaves the sets of an earlier release alone when it restores a backup', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();
  await ctx.run(['backup', '--to', join(ctx.folder, 'saved')]);

  ctx.writeFilesFolder('shared/000000000041', { complete: '' });

  const code = await ctx.run(['restore', '--from', join(ctx.folder, 'saved'), '--yes'], {
    NIXIE_BACKUP_DIR: join(ctx.folder, 'shared'),
  });

  expect({ code, files: ctx.readFiles('shared') }).toStrictEqual({
    code: 0,
    files: ['000000000041'],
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

test('it refuses check-encoder on a folder that holds no model with exit code 1', async () => {
  const ctx = setupTest();

  const code = await ctx.run(['check-encoder'], { NIXIE_ENCODER_DIR: '/absent/encoder' });

  expect({ code, lines: ctx.lines }).toStrictEqual({
    code: 1,
    lines: [
      expect.stringMatching(
        /^refused encoder: Error: the encoder model in \/absent\/encoder is not the pinned one/u,
      ),
    ],
  });
});

test.skipIf(encoderDir === '')(
  'it reports check-encoder on the real model with exit code 0',
  async () => {
    const ctx = setupTest();
    const modelDir = process.env['NIXIE_ENCODER_DIR'] ?? '';

    const code = await ctx.run(['check-encoder'], { NIXIE_ENCODER_DIR: modelDir });

    expect({ code, lines: ctx.lines }).toStrictEqual({
      code: 0,
      lines: [
        `the encoder in ${modelDir} encoded a query as 768 numbers and matched it by meaning`,
      ],
    });
  },
);

test('it exits 1 when the host socket cannot open, and a later start works', async () => {
  const ctx = setupTest();
  const socketPath = `${ctx.dataPath}.host.sock`;

  await ctx.writeInstalledStore();

  // A folder at the socket's path, which nixie never removes.
  mkdirSync(socketPath);

  const failed = await ctx.run(['start']);

  rmSync(socketPath, { recursive: true });

  const started = await ctx.run(['start']);

  expect({ failed, started, lines: ctx.readLog() }).toStrictEqual({
    failed: 1,
    started: 0,
    lines: [
      {
        event: 'nixie.start_refused',
        level: 'error',
        reason: 'host-socket',
        detail: expect.stringMatching(/host\.sock: /u),
      },
      { event: 'nixie.running', dataPath: ctx.dataPath },
      { event: 'nixie.stopped' },
    ],
  });
});

test('it refuses startup when the impd token file is missing and a later start without the sandbox works', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();

  const code = await ctx.run(['start'], {
    NIXIE_IMPD_URL: 'http://127.0.0.1:9',
    NIXIE_IMPD_TOKEN_PATH: '/nonexistent/impd-token',
    NIXIE_MODEL_IMAGE: `guest@sha256:${'a'.repeat(64)}`,
  });

  const refusal = ctx.readLog().at(-1);

  const later = await ctx.run(['start']);

  expect({ code, refusal, later }).toStrictEqual({
    code: 1,
    refusal: {
      event: 'nixie.start_refused',
      level: 'error',
      reason: 'model',
      detail:
        'check the sandbox image settings, NIXIE_IMPD_URL and NIXIE_IMPD_TOKEN_PATH, or unset the sandbox settings to start without the sandbox runtime',
      error: 'Error',
      code: 'ENOENT',
      path: '/nonexistent/impd-token',
    },
    later: 0,
  });
});

test('it reads the sandbox host token into the secrets that the secrets service scrubs', async () => {
  const ctx = setupTest();

  const imp = await startHostImpd();

  await ctx.writeInstalledStore();

  writeFileSync(ctx.modelEnv.NIXIE_IMPD_TOKEN_PATH, imp.token);

  const read: string[] = [];

  await ctx.run(
    ['start'],
    { ...ctx.modelEnv, NIXIE_IMPD_URL: imp.impd.url },
    {
      openRuntime: async (settings, images, mounted) => {
        await openImpdRuntime(settings, images, mounted).catch(() => null);

        read.push(...mounted.secrets);
        throw new Error('the test opens no runtime');
      },
    },
  );

  expect(read).toContain(imp.token);
});

test('it refuses a start with a token that impd refuses', async () => {
  const ctx = setupTest();

  const imp = await startHostImpd();

  await ctx.writeInstalledStore();

  writeFileSync(ctx.modelEnv.NIXIE_IMPD_TOKEN_PATH, 'another-garden-token');

  const code = await ctx.run(['start'], { ...ctx.modelEnv, NIXIE_IMPD_URL: imp.impd.url });

  expect({ code, line: ctx.readLog().at(-1) }).toStrictEqual({
    code: 1,
    line: expect.objectContaining({ event: 'nixie.start_refused', reason: 'model' }),
  });
});

test('it refuses a start whose impd fails with the code of the failure, and none of its message', async () => {
  const ctx = setupTest();

  const imp = await startHostImpd();

  await ctx.writeInstalledStore();

  writeFileSync(ctx.modelEnv.NIXIE_IMPD_TOKEN_PATH, 'bean42');

  imp.impd.fail('system/info', {
    code: 'FORBIDDEN',
    status: 403,
    message: 'the token bean42 may not read this',
  });

  const code = await ctx.run(['start'], { ...ctx.modelEnv, NIXIE_IMPD_URL: imp.impd.url });

  expect({ code, line: ctx.readLog().at(-1) }).toStrictEqual({
    code: 1,
    line: expect.objectContaining({
      event: 'nixie.start_refused',
      reason: 'model',
      code: 'FORBIDDEN',
    }),
  });
});

test('it logs the class of what failed at an impd, and none of its message', async () => {
  const ctx = setupTest();

  const imp = await startHostImpd();

  await ctx.writeInstalledStore();

  writeFileSync(ctx.modelEnv.NIXIE_IMPD_TOKEN_PATH, 'bean42');

  imp.impd.fail('system/info', {
    code: 'SERVICE_UNAVAILABLE',
    status: 503,
    message: "can't check the token bean42 yet",
  });

  ctx.startUntilStopped({ ...ctx.modelEnv, NIXIE_IMPD_URL: imp.impd.url });

  await waitFor(() => {
    expect(ctx.readLog()).toContainEqual({
      event: 'kernel.worker_failed',
      level: 'warn',
      worker: 'sandboxes.host',
      error: 'Error',
    });
  });

  expect(ctx.lines.join('\n')).not.toInclude('check the token');
});

test('it starts while nothing answers at the impd address, and logs that it reaches no sandbox host', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();

  writeFileSync(ctx.modelEnv.NIXIE_IMPD_TOKEN_PATH, 'garden-impd-token');

  const started = ctx.startUntilStopped(ctx.modelEnv);

  await waitFor(() => {
    expect(ctx.readLog()).toIncludeAllPartialMembers([
      { worker: 'sandboxes.host' },
      { event: 'health.part_unready', part: 'sandboxes' },
    ]);
  });

  const code = await started.stop();

  expect({
    code,
    events: ctx
      .readLog()
      .map((line) => line.event)
      .toSorted(),
  }).toStrictEqual({
    code: 0,
    events: ['health.part_unready', 'kernel.worker_failed', 'nixie.running', 'nixie.stopped'],
  });
});

test('it starts with removed model file settings and logs unknown keys without their values', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();

  writeFileSync(ctx.modelEnv.NIXIE_IMPD_TOKEN_PATH, 'garden-impd-token');

  const started = await ctx.startRunning({
    ...ctx.modelEnv,
    NIXIE_MODEL_API: 'Secret-Marker-91',
    NIXIE_MODEL_KEY_PATH: '/nonexistent/Secret-Marker-91',
  });

  const code = await started.stop();

  expect({
    code,
    warned: ctx.readLog().slice(0, 2),
    isValueShown: ctx.lines.join('\n').includes('Secret-Marker-91'),
  }).toMatchObject({
    code: 0,
    warned: [
      { level: 'warn', event: 'config.unknown_key', key: 'NIXIE_MODEL_API' },
      { level: 'warn', event: 'config.unknown_key', key: 'NIXIE_MODEL_KEY_PATH' },
    ],
    isValueShown: false,
  });
});

test('it refuses to start a store nobody installed before it reads the impd token file', async () => {
  const ctx = setupTest();

  const code = await ctx.run(['start'], {
    NIXIE_IMPD_URL: 'http://127.0.0.1:9',
    NIXIE_IMPD_TOKEN_PATH: '/nonexistent/impd-token',
    NIXIE_MODEL_IMAGE: `guest@sha256:${'a'.repeat(64)}`,
  });

  expect({ code, lines: ctx.readLog() }).toStrictEqual({
    code: 1,
    lines: [
      {
        event: 'nixie.start_refused',
        level: 'error',
        reason: 'not-installed',
        detail: `no store at ${ctx.dataPath}; run the install first`,
      },
    ],
  });
});

test('it asks for an operator code past every setting it refuses, and names each', async () => {
  const ctx = setupTest();

  const code = await ctx.run(['enrol-code'], {
    NIXIE_OWNER_ZONE: 'Garden/Shed',
    NIXIE_PORT: 'eighty',
    NIXIE_WAKE_AFTER: 'soon',
  });

  expect({ code, lines: ctx.lines }).toStrictEqual({
    code: 1,
    lines: [
      'refused bad-setting: NIXIE_OWNER_ZONE must be an IANA time zone, such as Australia/Sydney',
      'refused bad-setting: NIXIE_WAKE_AFTER must be a duration such as 500ms, 5s, 10m or 24h',
      'refused bad-setting: NIXIE_PORT must be a port from 1 to 65535, or 0 for any free port',
      `refused not-running: no nixie answers at ${ctx.dataPath}.host.sock; run nixie start first`,
    ],
  });
});

test('it names a settings file it refuses with each control character escaped', async () => {
  const ctx = setupTest();

  const code = await ctx.run(['install'], {
    NIXIE_CONFIG_PATH: `${ctx.folder}/\u{1B}[2J\u{202E}shed.yaml`,
  });

  expect({ code, lines: ctx.lines }).toStrictEqual({
    code: 1,
    lines: [
      String.raw`refused bad-config: nixie can't read ${ctx.folder}/\u001b[2J\u202eshed.yaml, which NIXIE_CONFIG_PATH names; put the settings file there, and let nixie's user read it`,
    ],
  });
});

test('it logs an unknown setting with each control character of its name escaped', async () => {
  const ctx = setupTest();

  await ctx.run(['start'], { 'NIXIE_\u{1B}[2J\u{9B}\u{202E}SHED': 'on' });

  expect(ctx.lines[0]).toEndWith(
    String.raw`"event":"config.unknown_key","level":"warn","key":"NIXIE_\u001b[2J\u009b\u202eSHED"}`,
  );
});

test('it answers check-encoder with an empty NIXIE_ENCODER_DIR with the usage line, past every setting it refuses', async () => {
  const ctx = setupTest();

  const code = await ctx.run(['check-encoder'], {
    NIXIE_ENCODER_DIR: '',
    NIXIE_OWNER_ZONE: 'Garden/Shed',
    NIXIE_PORT: 'eighty',
  });

  expect({ code, lines: ctx.lines }).toStrictEqual({
    code: 2,
    lines: [
      'refused bad-setting: NIXIE_OWNER_ZONE must be an IANA time zone, such as Australia/Sydney',
      'refused bad-setting: NIXIE_PORT must be a port from 1 to 65535, or 0 for any free port',
      expect.stringMatching(
        /^usage: nixie install \| nixie start \| nixie enrol-code.*start searches by keywords alone$/u,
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
        /^usage: nixie install \| nixie start \| nixie enrol-code.*start searches by keywords alone$/u,
      ),
    ],
  });
});

test.each([
  [
    'NIXIE_OWNER_ZONE',
    { NIXIE_OWNER_ZONE: 'Secret-Marker-91' },
    1,
    /^refused bad-setting: NIXIE_OWNER_ZONE must be an IANA time zone, such as Australia\/Sydney$/u,
  ],
  [
    'NIXIE_PORT',
    { NIXIE_PORT: 'Secret-Marker-91' },
    1,
    /^refused bad-setting: NIXIE_PORT must be a port from 1 to 65535, or 0 for any free port$/u,
  ],
  [
    'NIXIE_WAKE_AFTER',
    { NIXIE_WAKE_AFTER: 'Secret-Marker-91' },
    1,
    /^refused bad-setting: NIXIE_WAKE_AFTER must be a duration such as 500ms, 5s, 10m or 24h$/u,
  ],
  [
    'NIXIE_EGRESS_DENY',
    { NIXIE_EGRESS_DENY: '10.0.0.0/8 Secret-Marker-91' },
    1,
    /^refused bad-setting: NIXIE_EGRESS_DENY must hold addresses or networks, such as 203\.0\.113\.4 or 10\.0\.0\.0\/8, split on commas or spaces$/u,
  ],
  [
    'NIXIE_LOCAL_ORIGINS',
    { NIXIE_LOCAL_ORIGINS: 'http://localhost:11434 Secret-Marker-91' },
    1,
    /^refused bad-setting: NIXIE_LOCAL_ORIGINS must hold origins, such as http:\/\/localhost:11434, split on commas or spaces$/u,
  ],
  [
    'NIXIE_MODEL_IMAGE',
    { NIXIE_IMPD_URL: 'Secret-Marker-91', NIXIE_IMPD_TOKEN_PATH: 'Secret-Marker-91' },
    1,
    /^refused model: a sandbox host needs all of NIXIE_IMPD_URL, NIXIE_IMPD_TOKEN_PATH, NIXIE_MODEL_IMAGE, so set NIXIE_MODEL_IMAGE too$/u,
  ],
] as const)(
  'it refuses a start over a bad %s with its own refusal, printing no setting value',
  async (_name, extra, expectedCode, refusal) => {
    const ctx = setupTest();

    const code = await ctx.run(['start'], extra);

    expect({ code, lines: ctx.lines }).toStrictEqual({
      code: expectedCode,
      lines: [expect.stringMatching(refusal)],
    });
  },
);

test('it warns of a misspelt variable and an unknown file key without their values, and starts', async () => {
  const ctx = setupTest();
  const configPath = join(ctx.folder, 'config.yaml');

  writeFileSync(configPath, 'trowel: Secret-Marker-91\n');

  await ctx.writeInstalledStore();

  const started = await ctx.startRunning({
    NIXIE_CONFIG_PATH: configPath,
    NIXIE_EGRES_DENY: 'Secret-Marker-91',
  });

  const code = await started.stop();

  const log = ctx.readLog();

  expect({
    code,
    warned: log.slice(0, 2),
    isValueShown: ctx.lines.join('\n').includes('Secret-Marker-91'),
  }).toMatchObject({
    code: 0,
    warned: [
      { level: 'warn', event: 'config.unknown_key', key: 'trowel' },
      {
        level: 'warn',
        event: 'config.unknown_key',
        key: 'NIXIE_EGRES_DENY',
        hint: 'did you mean NIXIE_EGRESS_DENY?',
      },
    ],
    isValueShown: false,
  });
});

test('it signs a browser in with the code nixie enrol-code prints, lists your operations, and stops cleanly', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();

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

  await ctx.writeInstalledStore();

  const served = await ctx.startServed();
  const device = await served.enrolDevice();
  const current = await device.client.session.current({});

  expect(current).toStrictEqual({
    sessionID: device.sessionID,
    sessionKind: 'app',
    deviceName: expect.any(String),
    actor: { id: expect.any(String), label: 'you' },
    lock: {
      isLocked: false,
      lockNumber: 0,
      afterMinutes: null,
      locksAtMs: null,
      nowMs: expect.any(Number),
    },
  });
});

test('it refuses to follow from a seq past the head of the log', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();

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
      expect.stringMatching(/^backed up .* into .*saved; the copy took \d+ ms$/u),
      expect.stringMatching(/^the backup holds no root key/u),
    ],
    waits: [[expect.toBeWithin(1, 10_000)]],
  });
});

test.each([
  {
    title: 'without a code image',
    env: {},
    held: ['nixie-model-guest-aaaaaaaaaaaa'],
  },
  {
    title: 'with a code image',
    env: { NIXIE_CODE_IMAGE: `code@sha256:${'b'.repeat(64)}` },
    held: ['nixie-code-bbbbbbbbbbbb', 'nixie-model-guest-aaaaaaaaaaaa'],
  },
  {
    title: 'with a computer image',
    env: { NIXIE_COMPUTER_IMAGE: `computer@sha256:${'c'.repeat(64)}` },
    held: ['nixie-computer-cccccccccccc', 'nixie-model-guest-aaaaaaaaaaaa'],
  },
])(
  'it starts on a model $title, holds each image on impd under the start of its digest, and stops',
  async (row) => {
    const ctx = setupTest();

    const model = await ctx.startFakeModel();

    // the images that a row may name, which the test impd adds with no registry
    model.impd.stubImage(`guest@sha256:${'a'.repeat(64)}`, { digest: `sha256:${'a'.repeat(64)}` });
    model.impd.stubImage(`code@sha256:${'b'.repeat(64)}`, { digest: `sha256:${'b'.repeat(64)}` });

    model.impd.stubImage(`computer@sha256:${'c'.repeat(64)}`, {
      digest: `sha256:${'c'.repeat(64)}`,
    });

    await ctx.writeInstalledStore();

    // nixie starts before impd holds the images, so the stop waits until it does
    const stopRequested = waitFor(async () => {
      const held = await model.readHeldImages();

      expect(held).toStrictEqual([...row.held]);
    });

    // a nixie with a computer reads the exchange rates as it starts
    const rates = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      fetch: () => Response.json({ date: '2026-12-04', rates: { EUR: 0.8 } }),
    });

    onTestFinished(async () => {
      await rates.stop(true);
    });

    const ratesOrigin = `http://localhost:${String(rates.port)}`;

    const env = {
      ...ctx.modelEnv,
      ...row.env,
      NIXIE_RATES_URL: ratesOrigin,
      NIXIE_LOCAL_ORIGINS: ratesOrigin,
    };

    const code = await ctx.run(['start'], env, { ...model.ports, stopRequested });

    expect({
      code,
      adds: model.readImageAdds().toSorted(),
      lines: ctx.readLog(),
    }).toStrictEqual({
      code: 0,
      adds: [...row.held],
      lines: [{ event: 'nixie.running', dataPath: ctx.dataPath }, { event: 'nixie.stopped' }],
    });
  },
);

test('it leaves the store free when the host refuses the root key', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();

  writeFileSync(ctx.rootKeyPath, crypto.getRandomValues(new Uint8Array(32)));

  const code = await ctx.run(['start']);

  expect({ code, line: ctx.readLog().at(-1), store: await ctx.reopenStore() }).toStrictEqual({
    code: 1,
    line: expect.objectContaining({ event: 'nixie.start_refused', reason: 'key' }),
    store: 'opened',
  });
});

test('it frees the store, before the host starts, when the port is taken', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();

  const taken = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response('taken') });

  onTestFinished(async () => {
    await taken.stop(true);
  });

  const code = await ctx.run(['start'], { NIXIE_PORT: String(taken.port) });

  expect({
    code,
    line: ctx.readLog().at(-1),
    hostSocket: existsSync(ctx.socketPath),
    store: await ctx.reopenStore(),
  }).toStrictEqual({
    code: 1,
    line: expect.objectContaining({ event: 'nixie.start_refused', reason: 'port' }),
    hostSocket: false,
    store: 'opened',
  });
});

test('it refuses a second start on a running store as already-running, before it opens the sandbox runtime', async () => {
  const ctx = setupTest();

  const second = await ctx.startFakeModel();

  await ctx.writeInstalledStore();
  await ctx.startRunning();

  const code = await ctx.run(['start'], ctx.modelEnv, second.ports);

  expect({ code, line: ctx.readLog().at(-1), adds: second.readImageAdds() }).toStrictEqual({
    code: 1,
    line: expect.objectContaining({ event: 'nixie.start_refused', reason: 'already-running' }),
    adds: [],
  });
});

type StartContext = ReturnType<typeof setupTest>;

test.each([
  {
    title: 'has no root key',
    refusal: 'missing-root',
    env: {},
    arrange: (ctx: StartContext) => {
      rmSync(ctx.rootKeyPath);
    },
  },
  {
    title: 'has another root key',
    refusal: 'key',
    env: {},
    arrange: (ctx: StartContext) => {
      writeFileSync(ctx.rootKeyPath, crypto.getRandomValues(new Uint8Array(32)));
    },
  },
  {
    title: 'has a model it cannot open',
    refusal: 'model',
    env: {
      NIXIE_IMPD_URL: 'http://127.0.0.1:9',
      NIXIE_IMPD_TOKEN_PATH: '/nonexistent/impd-token',
      NIXIE_MODEL_IMAGE: `guest@sha256:${'a'.repeat(64)}`,
    },
    arrange: () => {},
  },
  {
    title: 'has a store that a newer release wrote',
    refusal: 'newer-store',
    env: {},
    arrange: (ctx: StartContext) => ctx.writeNewerVersion(),
  },
])('it leaves no port, socket or lock after a start that $title', async (row) => {
  const ctx = setupTest();
  const port = claimFreePorts(1).take();

  await ctx.writeInstalledStore();
  await row.arrange(ctx);

  const code = await ctx.run(['start'], { NIXIE_PORT: String(port), ...row.env });

  expect({
    code,
    refused: ctx.readLog().filter((line) => line['reason'] === row.refusal).length,
    port: await ctx.connect(port),
    socket: existsSync(ctx.socketPath),
    store: await ctx.reopenStore(),
  }).toStrictEqual({ code: 1, refused: 1, port: 'ECONNREFUSED', socket: false, store: 'opened' });
});

test('it serves on the address that NIXIE_LISTEN names, and on no other', async () => {
  const ctx = setupTest();
  const port = claimFreePorts(1).take();

  await ctx.writeInstalledStore();

  const started = ctx.startUntilStopped({ NIXIE_PORT: String(port), NIXIE_LISTEN: '::1' });

  const live = await waitFor(async () => {
    const response = await fetch(`http://[::1]:${String(port)}/health/live`);

    expect(response.status).toBe(200);

    return response.status;
  });

  const other = await ctx.connect(port);

  await started.stop();

  expect({ live, other }).toStrictEqual({ live: 200, other: 'ECONNREFUSED' });
});

test('it leaves no port or socket after a start on a store that a restore holds, and leaves the lock to the restore', async () => {
  const ctx = setupTest();
  const port = claimFreePorts(1).take();

  await ctx.writeInstalledStore();

  const lock = ctx.holdWriterLock();

  const code = await ctx.run(['start'], { NIXIE_PORT: String(port) });
  const whileHeld = await ctx.reopenStore();

  lock.release();

  expect({
    code,
    line: ctx.readLog().at(-1),
    port: await ctx.connect(port),
    socket: existsSync(ctx.socketPath),
    whileHeld,
    store: await ctx.reopenStore(),
  }).toStrictEqual({
    code: 1,
    line: expect.objectContaining({ event: 'nixie.start_refused', reason: 'store-locked' }),
    port: 'ECONNREFUSED',
    socket: false,
    whileHeld: 'locked',
    store: 'opened',
  });
});

test('it leaves no port, socket, lock or loop after a start that throws once the host runs', async () => {
  const ctx = setupTest();
  const port = claimFreePorts(1).take();
  const waits = { count: 0 };

  // Counts the waits under way, so a loop that nothing ended still shows as one.
  const clock = {
    ...systemClock,
    sleep: async (delayMs: number, signal?: AbortSignal) => {
      waits.count += 1;

      try {
        await systemClock.sleep(delayMs, signal);
      } finally {
        waits.count -= 1;
      }
    },
  };

  await ctx.writeInstalledStore();

  const stop = Promise.withResolvers<void>();

  const ended = await toSettledResult(
    ctx.run(
      ['start'],
      { NIXIE_PORT: String(port) },
      {
        clock,
        stopRequested: stop.promise,
        print: (line) => {
          if (line.includes('"nixie.running"')) {
            stop.reject(new Error('the wait for a signal broke'));
          }
        },
      },
    ),
  );

  expect({
    ended,
    waits: waits.count,
    port: await ctx.connect(port),
    socket: existsSync(ctx.socketPath),
    store: await ctx.reopenStore(),
  }).toStrictEqual({
    ended: { status: 'fulfilled', value: 1 },
    waits: 0,
    port: 'ECONNREFUSED',
    socket: false,
    store: 'opened',
  });
});

test("it exits when the store's thread ends", async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();

  const workers = recordWorkers();

  const stopRequested = new Promise<void>(() => {});

  const exit = ctx.run(['start'], {}, { stopRequested });

  await waitFor(() => {
    expect(ctx.readLog()).toStrictEqual([{ event: 'nixie.running', dataPath: ctx.dataPath }]);
  });

  workers[0]?.terminate();

  const code = await exit;

  const events = ctx.readLog().map((line) => line.event);

  expect({ code, ended: events[1], last: events.at(-1) }).toStrictEqual({
    code: 1,
    ended: 'store.ended',
    last: 'nixie.stopped',
  });
});

test('it answers health --live with 0 through a whole start that copies and upgrades the store', async () => {
  const ctx = setupTest();

  await ctx.installOneMigrationBehind();

  const started = ctx.startUntilStopped({});

  const codes = await ctx.readExitsUntilRunning(['--live']);

  const copies = ctx.readUpgradeCopies().length;

  await started.stop();

  expect({ codes, copies }).toStrictEqual({ codes: [0], copies: 1 });
});

test('it answers health with each part and its line within seconds of a start', async () => {
  const ctx = setupTest();
  const printed: string[] = [];

  await ctx.writeInstalledStore();
  await ctx.startRunning();

  const code = await waitFor(async () => {
    const exit = await ctx.run(
      ['health'],
      {},
      {
        print: (line) => {
          printed.push(line);
        },
      },
    );

    expect(printed.at(-1)).toInclude('No plan is signed in.');
    expect(exit).toBe(0);

    return exit;
  });

  const report: unknown = JSON.parse(printed.at(-1) ?? '');

  expect({ code, report }).toStrictEqual({
    code: 0,
    report: {
      status: 'ready',
      parts: [
        { part: 'store', isReady: true },
        { part: 'disk', isReady: true },
        { part: 'files', isReady: true },
        { part: 'turns', isReady: true },
        { part: 'models', isReady: true, note: 'No plan is signed in.' },
        { part: 'google', isReady: true },
        { part: 'work', isReady: true },
      ],
    },
  });
});

test('it starts on a store with a damaged page, and health says so and is unready', async () => {
  const ctx = setupTest();
  const port = claimFreePorts(1).take();

  await ctx.writeInstalledStore();

  // A start reads nothing through this index.
  writeDamagedPage(ctx.dataPath, 'notebook_links_to');

  await ctx.startRunning({ NIXIE_PORT: String(port) });

  await waitFor(async () => {
    const printed: string[] = [];

    await ctx.run(
      ['health'],
      {},
      {
        print: (line) => {
          printed.push(line);
        },
      },
    );

    expect(JSON.parse(printed.at(-1) ?? '')).toStrictEqual({
      status: 'unready',
      parts: expect.arrayContaining([
        {
          part: 'store',
          isReady: false,
          reason: expect.stringMatching(/^the integrity check found \d+ problems?$/u),
        },
      ]),
    });
  });

  const ready = await fetch(`http://localhost:${String(port)}/health/ready`);
  const word = await ready.json();

  expect({ status: ready.status, word }).toStrictEqual({
    status: 503,
    word: { status: 'unready' },
  });
});

test('it says in its health how full the disk is, by the volume it is given to read', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();

  ctx.startUntilStopped({}, { readVolume: () => Promise.resolve({ blocks: 100, bavail: 7 }) });

  const line = await waitFor(() => {
    const found = ctx
      .readLog()
      .find((entry) => entry.event === 'health.part_unready' && entry['part'] === 'disk');

    invariant(found, 'the disk is not unready yet');

    return found;
  });

  expect(line).toMatchObject({ reason: 'the volume that holds nixie.db is 93% full' });
});

test('it names the sandboxes in its health when their host is away as nixie starts', async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();

  writeFileSync(ctx.modelEnv.NIXIE_IMPD_TOKEN_PATH, 'garden-impd-token');

  // nothing listens at the impd address in these settings
  await ctx.startRunning(ctx.modelEnv);

  const report = await waitFor(async () => {
    const printed: string[] = [];

    await ctx.run(
      ['health'],
      {},
      {
        print: (line) => {
          printed.push(line);
        },
      },
    );

    const read: unknown = JSON.parse(printed.at(-1) ?? '');

    // Health says degraded too before each part's first check.
    expect(printed.at(-1)).not.toInclude('not checked yet');
    expect(read).toHaveProperty('status', 'degraded');

    return read;
  });

  expect(report).toStrictEqual({
    status: 'degraded',
    parts: [
      { part: 'store', isReady: true },
      { part: 'disk', isReady: true },
      { part: 'files', isReady: true },
      { part: 'sandboxes', isReady: false, reason: 'The sandbox host does not answer.' },
      { part: 'turns', isReady: true },
      expect.objectContaining({ part: 'models', isReady: true }),
      { part: 'google', isReady: true },
      { part: 'work', isReady: true },
    ],
  });
});

test.each([[['health', '--now']], [['health', '--live', '--live']]])(
  'it answers %j with the usage line',
  async (argv) => {
    const ctx = setupTest();

    const code = await ctx.run(argv);

    expect({ code, lines: ctx.lines }).toStrictEqual({
      code: 2,
      lines: [expect.stringMatching(/^usage: .* \| nixie health \[--live\] \| .*, with /u)],
    });
  },
);

test("it exits when the store's thread ends while the model still opens", async () => {
  const ctx = setupTest();

  await ctx.writeInstalledStore();

  writeFileSync(join(ctx.folder, 'impd.token'), 'leek-token');

  const workers = recordWorkers();
  const opening = Promise.withResolvers<void>();

  const exit = ctx.run(['start'], ctx.modelEnv, {
    stopRequested: new Promise<void>(() => {}),
    openRuntime: () => {
      opening.resolve();

      return Promise.withResolvers<never>().promise;
    },
  });

  await opening.promise;

  workers[0]?.terminate();

  const code = await exit;

  expect({ code, lines: ctx.readLog() }).toStrictEqual({
    code: 1,
    lines: [
      { event: 'store.ended', level: 'error' },
      { event: 'nixie.failed', level: 'error', error: 'Error' },
    ],
  });
});

test('it prints one line from health while another setting is refused', async () => {
  const ctx = setupTest();

  const code = await ctx.run(['health'], { NIXIE_PORT: 'the shed' });

  expect({ code, lines: ctx.lines }).toStrictEqual({
    code: 1,
    lines: [`refused not-running: no nixie answers at ${ctx.socketPath}; run nixie start first`],
  });
});

test('it prints the images its sandboxes run from, with no store and no root key', async () => {
  const ctx = setupTest();

  const code = await ctx.run(['sandbox-manifest'], {
    NIXIE_DATA_PATH: '',
    NIXIE_ROOT_KEY_PATH: '',
    NIXIE_MODEL_IMAGE: 'bun@sha256:a1',
    NIXIE_CODE_IMAGE: 'code@sha256:b2',
    NIXIE_COMPUTER_IMAGE: 'computer@sha256:d4',
    NIXIE_RENDER_IMAGE: 'draw@sha256:c3',
  });

  expect({ code, lines: ctx.lines }).toStrictEqual({
    code: 0,
    lines: [
      '{"model":"bun@sha256:a1","code":"code@sha256:b2","computer":"computer@sha256:d4","draw":"draw@sha256:c3"}',
    ],
  });
});
