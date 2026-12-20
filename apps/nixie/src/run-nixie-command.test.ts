import { expect, onTestFinished, spyOn, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createConnection } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildNixieClient, clientHeaderName } from '@heynixie/contract';
import type { ToolTargetResolver } from '@heynixie/sandbox';
import { startImpSandboxes } from '@heynixie/sandbox-imp';
import { startFakeImp } from '@heynixie/sandbox-imp/test-utils';
import { openSqliteStore } from '@heynixie/store-sqlite';
import { systemClock } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import type { ModelHostPorts } from './model-guest/start-model-from-settings.ts';
import { runNixieCommand } from './run-nixie-command.ts';
import type { CommandIO } from './run-nixie-command.ts';
import { startNixieHost } from './start/start-nixie-host.ts';
import { systemIDs } from './start/system-ids.ts';
import { writeInstalledStore } from './test-utils/write-installed-store.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-command-'));

  onTestFinished(() => {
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

    onTestFinished(async () => {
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

  expect({ names, exit, isSocketLeft: existsSync(ctx.socketPath) }).toStrictEqual({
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

  expect(readFirstEvent()).rejects.toMatchObject({ code: 'NOT_FOUND' });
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
