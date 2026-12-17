import { expect, onTestFinished, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runNixieCommand } from './run-nixie-command.ts';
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

  return {
    dataPath,
    lines,
    writeInstalledStore: () => writeInstalledStore(folder),
    run: (argv: readonly string[], extraEnv: Readonly<Record<string, string>> = {}) =>
      runNixieCommand({
        argv,
        fetch,
        env: { NIXIE_DATA_PATH: dataPath, NIXIE_ROOT_KEY_PATH: rootKeyPath, ...extraEnv },
        print: (line) => {
          lines.push(line);
        },
        stopRequested: Promise.resolve(),
      }),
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
