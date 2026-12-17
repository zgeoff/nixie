import { expect, onTestFinished, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { buildStubSandboxes } from '@heynixie/sandbox/test-utils';
import { waitFor } from '@zgeoff/testing';
import type { ModelHostPorts } from './model-guest/start-model-from-settings.ts';
import { NO_RULES_WARNING } from './rules/constants.ts';
import { runNixieCommand } from './run-nixie-command.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-command-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const rootKeyPath = join(folder, 'root.key');

  writeFileSync(rootKeyPath, crypto.getRandomValues(new Uint8Array(32)));

  const env = { NIXIE_DATA_PATH: join(folder, 'nixie.db'), NIXIE_ROOT_KEY_PATH: rootKeyPath };
  const lines: string[] = [];

  const usage =
    'usage: nixie install | nixie start | nixie enrol-code, with NIXIE_DATA_PATH and NIXIE_ROOT_KEY_PATH set; to serve the API and web client on loopback, set NIXIE_PORT (default 8080; in a container, reach it on the host network) and NIXIE_WEB_DIR as needed, then sign a browser in with a code from nixie enrol-code; NIXIE_OWNER_ZONE (default UTC) sets the zone of task schedules, NIXIE_DEFINITIONS_DIR and NIXIE_OWNER_NAME shape the prompt the model gets, and NIXIE_WAKE_AFTER, a duration such as 15m, wakes the idle conversation; NIXIE_MODEL_API turns the model on, with NIXIE_MODEL, NIXIE_MODEL_BASE_URL, NIXIE_MODEL_EFFORT, NIXIE_MODEL_CREDENTIAL (default api_key), NIXIE_MODEL_KEY_PATH, NIXIE_MODEL_CONTEXT_WINDOW, NIXIE_IMPD_URL, NIXIE_IMPD_TOKEN_PATH and NIXIE_MODEL_IMAGE, and NIXIE_CODE_IMAGE, pinned by its digest, lets the model run code; nixie check-encoder, with NIXIE_ENCODER_DIR set';

  // One sandbox runtime that every host of the test shares, as hosts share an impd, which keeps
  // each label a host removes. Only a model start reaches it.
  const removed: string[] = [];
  const shared = buildStubSandboxes().adapter;

  const modelPorts: ModelHostPorts = {
    openSandboxes: () =>
      Promise.resolve({
        ...shared,
        addImage: () => Promise.resolve(),
        removeOwned: (owner) => {
          removed.push(owner);

          return Promise.resolve(0);
        },
      }),
    readGuestScript: () => Promise.resolve(new Uint8Array(8)),
  };

  const modelSettings = {
    NIXIE_MODEL_API: 'anthropic-messages',
    NIXIE_MODEL: 'garden-model-1',
    NIXIE_MODEL_BASE_URL: 'https://models.example.test',
    NIXIE_MODEL_EFFORT: 'medium',
    NIXIE_MODEL_KEY_PATH: join(folder, 'model.key'),
    NIXIE_MODEL_CONTEXT_WINDOW: '200000',
    NIXIE_IMPD_URL: 'http://127.0.0.1:9',
    NIXIE_IMPD_TOKEN_PATH: join(folder, 'impd.token'),
    NIXIE_MODEL_IMAGE: `guest@sha256:${'a'.repeat(64)}`,
    NIXIE_CODE_IMAGE: `code@sha256:${'b'.repeat(64)}`,
  };

  // Writes each named rules file into a folder of the test's own, and returns the folder.
  const makeRulesDir = (files: Readonly<Record<string, string>>) => {
    const rulesDir = join(folder, 'rules');

    mkdirSync(rulesDir);

    for (const [name, text] of Object.entries(files)) {
      writeFileSync(join(rulesDir, name), text);
    }

    return rulesDir;
  };

  return {
    env,
    lines,
    usage,
    makeRulesDir,
    run: (
      argv: readonly string[],
      stopRequested: Promise<void>,
      extraEnv: Readonly<Record<string, string>> = {},
    ) =>
      runNixieCommand({
        argv,
        fetch,
        env: { ...env, ...extraEnv },
        print: (line) => {
          lines.push(line);
        },
        stopRequested,
      }),

    // Runs the command as run does, with the shared runtime in place of impd.
    runOnSharedRuntime: (
      argv: readonly string[],
      stopRequested: Promise<void>,
      extraEnv: Readonly<Record<string, string>>,
    ) =>
      runNixieCommand({
        argv,
        fetch,
        env: { ...env, ...extraEnv },
        print: (line) => {
          lines.push(line);
        },
        stopRequested,
        modelPorts,
      }),
    removed,
    modelSettings,
  };
}

test('it refuses a command it does not know with the usage line and exit code 2', async () => {
  const ctx = setupTest();

  const code = await ctx.run(['serve'], Promise.resolve());

  expect({ code, lines: ctx.lines }).toStrictEqual({
    code: 2,
    lines: [ctx.usage],
  });
});

test('it refuses a known command followed by another argument with the usage line and exit code 2', async () => {
  const ctx = setupTest();

  const code = await ctx.run(['install', '--help'], Promise.resolve());

  expect({ code, lines: ctx.lines }).toStrictEqual({
    code: 2,
    lines: [ctx.usage],
  });
});

test('it refuses a model whose impd token file is missing, naming the settings to check, and opens no store', async () => {
  const ctx = setupTest();

  const code = await ctx.run(['start'], Promise.resolve(), {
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

  expect({
    code,
    lines: ctx.lines,
    isStoreMade: existsSync(ctx.env.NIXIE_DATA_PATH),
  }).toStrictEqual({
    code: 1,
    lines: [
      NO_RULES_WARNING,
      expect.stringMatching(
        /^refused model: .*impd-token.*; check the NIXIE_MODEL, NIXIE_CODE_IMAGE and NIXIE_IMPD settings and their files, or unset NIXIE_MODEL_API to start nixie without a model$/u,
      ),
    ],
    isStoreMade: false,
  });
});

test('it refuses NIXIE_CODE_IMAGE without a model, with the usage line', async () => {
  const ctx = setupTest();

  const code = await ctx.run(['start'], Promise.resolve(), {
    NIXIE_CODE_IMAGE: `code@sha256:${'b'.repeat(64)}`,
  });

  expect({ code, lines: ctx.lines }).toStrictEqual({
    code: 2,
    lines: [
      `${ctx.usage}; NIXIE_CODE_IMAGE runs the model's code, so set NIXIE_MODEL_API and the model's settings too, or unset NIXIE_CODE_IMAGE`,
    ],
  });
});

test('it refuses NIXIE_WAKE_AFTER without a model, with the usage line', async () => {
  const ctx = setupTest();

  const code = await ctx.run(['start'], Promise.resolve(), { NIXIE_WAKE_AFTER: '15m' });

  expect({ code, lines: ctx.lines }).toStrictEqual({
    code: 2,
    lines: [
      `${ctx.usage}; NIXIE_WAKE_AFTER wakes the model, so set NIXIE_MODEL_API and the model's settings too, or unset NIXIE_WAKE_AFTER`,
    ],
  });
});

test('it refuses incomplete model settings with the usage line, naming what is missing', async () => {
  const ctx = setupTest();

  const code = await ctx.run(['start'], Promise.resolve(), {
    NIXIE_MODEL_API: 'anthropic-messages',
  });

  expect({ code, lines: ctx.lines }).toStrictEqual({
    code: 2,
    lines: [
      `${ctx.usage}; NIXIE_MODEL_API is set, so set NIXIE_MODEL, NIXIE_MODEL_BASE_URL, NIXIE_MODEL_EFFORT, NIXIE_MODEL_KEY_PATH, NIXIE_MODEL_CONTEXT_WINDOW, NIXIE_IMPD_URL, NIXIE_IMPD_TOKEN_PATH, NIXIE_MODEL_IMAGE too`,
    ],
  });
});

test('it installs with a model set, since install runs no model', async () => {
  const ctx = setupTest();

  const code = await ctx.run(['install'], Promise.resolve(), {
    NIXIE_MODEL_API: 'anthropic-messages',
  });

  expect({ code, last: ctx.lines.at(-1) }).toStrictEqual({
    code: 0,
    last: expect.stringMatching(/^installed /u),
  });
});

test('it installs with NIXIE_WAKE_AFTER and no model, since install wakes nothing', async () => {
  const ctx = setupTest();

  const code = await ctx.run(['install'], Promise.resolve(), { NIXIE_WAKE_AFTER: '15m' });

  expect({ code, last: ctx.lines.at(-1) }).toStrictEqual({
    code: 0,
    last: expect.stringMatching(/^installed /u),
  });
});

test('it installs with a bad NIXIE_PORT, since install serves nothing', async () => {
  const ctx = setupTest();

  const code = await ctx.run(['install'], Promise.resolve(), { NIXIE_PORT: 'eighty' });

  expect({ code, last: ctx.lines.at(-1) }).toStrictEqual({
    code: 0,
    last: expect.stringMatching(/^installed /u),
  });
});

test('it starts with an empty NIXIE_ENCODER_DIR as if it were unset', async () => {
  const ctx = setupTest();

  await ctx.run(['install'], Promise.resolve());

  const code = await ctx.run(['start'], Promise.resolve(), { NIXIE_ENCODER_DIR: '' });

  expect({ code, lines: ctx.lines.slice(1) }).toStrictEqual({
    code: 0,
    lines: [
      'warning: no rules are in force, so every tool call of the assistant waits for your approval; set NIXIE_RULES_DIR to a folder of rules files',
      expect.stringMatching(/^running /u),
      expect.stringMatching(/^stopped; closed /u),
    ],
  });
});

test('it refuses to start, naming the file and the field, when a rules file holds a bad rule', async () => {
  const ctx = setupTest();
  const rulesDir = ctx.makeRulesDir({ 'notes.yaml': 'ask-notes:\n  outcome: maybe\n' });

  await ctx.run(['install'], Promise.resolve());

  const code = await ctx.run(['start'], Promise.resolve(), { NIXIE_RULES_DIR: rulesDir });

  expect({ code, lines: ctx.lines.slice(1) }).toStrictEqual({
    code: 1,
    lines: [expect.stringMatching(/^refused rules: .*notes\.yaml: ask-notes\.outcome: /u)],
  });
});

test('it starts under a rules folder and warns about each field it skips', async () => {
  const ctx = setupTest();

  const rulesDir = ctx.makeRulesDir({
    'memory.yaml':
      'allow-own-memories:\n  outcome: allow\n  tools: [memory.remember]\n  sources: [owner]\nask-memory:\n  outcome: ask\n  effects: [memory_write]\n',
  });

  await ctx.run(['install'], Promise.resolve());

  const code = await ctx.run(['start'], Promise.resolve(), { NIXIE_RULES_DIR: rulesDir });

  expect({ code, lines: ctx.lines.slice(1) }).toStrictEqual({
    code: 0,
    lines: [
      `warning: rule allow-own-memories in ${join(rulesDir, 'memory.yaml')}: this release can't read sources, so the allow rule is skipped`,
      expect.stringMatching(/^running /u),
      expect.stringMatching(/^stopped; closed /u),
    ],
  });
});

test('it prints an operator code from the running host, and removes its socket once stopped', async () => {
  const ctx = setupTest();

  await ctx.run(['install'], Promise.resolve());

  const stop = Promise.withResolvers<void>();
  const running = ctx.run(['start'], stop.promise);

  await waitFor(() => {
    expect(ctx.lines.at(-1)).toMatch(/^running /u);
  });

  const socketMode = statSync(`${ctx.env.NIXIE_DATA_PATH}.host.sock`).mode & 0o777;

  const code = await ctx.run(['enrol-code'], Promise.resolve());

  const printed = ctx.lines.at(-1);

  stop.resolve();

  await running;

  expect({
    code,
    printed,
    socketMode,
    socketLeft: existsSync(`${ctx.env.NIXIE_DATA_PATH}.host.sock`),
  }).toStrictEqual({
    code: 0,
    printed: expect.stringMatching(/^enrolment code [A-Z0-9-]+, works once until \d{4}-/u),
    socketMode: 0o600,
    socketLeft: false,
  });
});

test('it refuses an operator code when no nixie runs', async () => {
  const ctx = setupTest();

  const code = await ctx.run(['enrol-code'], Promise.resolve());

  expect({ code, lines: ctx.lines }).toStrictEqual({
    code: 1,
    lines: [
      expect.stringMatching(
        /^refused not-running: no nixie answers at .*host\.sock; run nixie start first$/u,
      ),
    ],
  });
});

test('it stops the host and exits 1 when the host socket cannot open, and a later start works', async () => {
  const ctx = setupTest();
  const socketPath = `${ctx.env.NIXIE_DATA_PATH}.host.sock`;

  await ctx.run(['install'], Promise.resolve());

  // A folder at the socket's path, which nixie never removes.
  mkdirSync(socketPath);

  const failed = await ctx.run(['start'], Promise.resolve());

  rmSync(socketPath, { recursive: true });

  const started = await ctx.run(['start'], Promise.resolve());

  expect({ failed, started, lines: ctx.lines.slice(1) }).toStrictEqual({
    failed: 1,
    started: 0,
    lines: [
      NO_RULES_WARNING,
      expect.stringMatching(/^start failed at host-socket: .*host\.sock: /u),
      NO_RULES_WARNING,
      expect.stringMatching(/^running /u),
      expect.stringMatching(/^stopped; closed /u),
    ],
  });
});

test('it refuses a second install of the same store with exit code 1', async () => {
  const ctx = setupTest();

  await ctx.run(['install'], Promise.resolve());

  const code = await ctx.run(['install'], Promise.resolve());

  expect({ code, last: ctx.lines.at(-1) }).toStrictEqual({
    code: 1,
    last: expect.stringMatching(/^refused check: a file is already at /u),
  });
});

test('it prints where it serves when given a port, and stops cleanly', async () => {
  const ctx = setupTest();

  await ctx.run(['install'], Promise.resolve());

  const served = waitFor(() => {
    expect(ctx.lines.at(-1)).toStartWith('serving ');
  });

  const code = await ctx.run(['start'], served, { NIXIE_PORT: '0' });

  expect({ code, lines: ctx.lines }).toStrictEqual({
    code: 0,
    lines: [
      expect.stringMatching(/^installed /u),
      expect.stringMatching(/^warning: no rules are in force/u),
      expect.stringMatching(/^running /u),
      expect.stringMatching(/^serving http:\/\/127\.0\.0\.1:\d+$/u),
      expect.stringMatching(/^stopped; closed /u),
    ],
  });
});

test.each(['http', '-1', '70000', '1.5'])(
  'it refuses NIXIE_PORT=%s with the usage line and exit code 2',
  async (port) => {
    const ctx = setupTest();

    const code = await ctx.run(['start'], Promise.resolve(), { NIXIE_PORT: port });

    expect({ code, lines: ctx.lines }).toStrictEqual({
      code: 2,
      lines: [`${ctx.usage}; NIXIE_PORT must be a port number`],
    });
  },
);

test('it refuses to start while NIXIE_OWNER_TOKEN_PATH is set, and says how browsers sign in', async () => {
  const ctx = setupTest();

  await ctx.run(['install'], Promise.resolve());

  const code = await ctx.run(['start'], Promise.resolve(), {
    NIXIE_OWNER_TOKEN_PATH: `${ctx.env.NIXIE_DATA_PATH}.owner-token`,
    NIXIE_PORT: '0',
  });

  expect({ code, lines: ctx.lines.slice(1) }).toStrictEqual({
    code: 1,
    lines: [
      'refused owner-token: nixie signs browsers in with enrolment codes now; unset NIXIE_OWNER_TOKEN_PATH, set NIXIE_PORT to serve, and run nixie enrol-code for a code',
    ],
  });
});

test('it starts headless when NIXIE_PORT is empty, as if it were unset', async () => {
  const ctx = setupTest();

  await ctx.run(['install'], Promise.resolve());

  const code = await ctx.run(['start'], Promise.resolve(), { NIXIE_PORT: '' });

  expect({ code, lines: ctx.lines.slice(2, 4) }).toStrictEqual({
    code: 0,
    lines: [expect.stringMatching(/^running /u), expect.stringMatching(/^stopped; closed /u)],
  });
});

test('it refuses check-encoder without NIXIE_ENCODER_DIR with the usage line and exit code 2', async () => {
  const ctx = setupTest();

  const code = await ctx.run(['check-encoder'], Promise.resolve());

  expect({ code, lines: ctx.lines }).toStrictEqual({ code: 2, lines: [ctx.usage] });
});

test('it checks the encoder without a store, and exits 1 on a folder that holds no model', async () => {
  const ctx = setupTest();

  const code = await ctx.run(['check-encoder'], Promise.resolve(), {
    NIXIE_DATA_PATH: '',
    NIXIE_ENCODER_DIR: ctx.env.NIXIE_DATA_PATH,
  });

  expect({ code, lines: ctx.lines }).toStrictEqual({
    code: 1,
    lines: [expect.stringMatching(/^refused encoder: /u)],
  });
});

test('it refuses an owner zone that is not an IANA time zone with the usage line and exit code 2', async () => {
  const ctx = setupTest();

  await ctx.run(['install'], Promise.resolve());

  const code = await ctx.run(['start'], Promise.resolve(), { NIXIE_OWNER_ZONE: 'Garden/Shed' });

  expect({ code, last: ctx.lines.at(-1) }).toStrictEqual({
    code: 2,
    last: `${ctx.usage}; NIXIE_OWNER_ZONE must be an IANA time zone, such as Australia/Sydney`,
  });
});

test.each(['15', '0m', '1.5h', 'soon'])(
  'it refuses to start with NIXIE_WAKE_AFTER set to %p, and says how to write it',
  async (wakeAfter) => {
    const ctx = setupTest();

    await ctx.run(['install'], Promise.resolve());

    const code = await ctx.run(['start'], Promise.resolve(), { NIXIE_WAKE_AFTER: wakeAfter });

    expect({ code, last: ctx.lines.at(-1) }).toStrictEqual({
      code: 2,
      last: `${ctx.usage}; NIXIE_WAKE_AFTER must be a duration such as 500ms, 5s, 10m or 24h`,
    });
  },
);

test.each(['Etc/UTC', 'US/Eastern', 'Asia/Calcutta'])(
  'it starts with the owner zone %s, which is a valid alias outside the canonical list',
  async (zone) => {
    const ctx = setupTest();

    await ctx.run(['install'], Promise.resolve());

    const code = await ctx.run(['start'], Promise.resolve(), { NIXIE_OWNER_ZONE: zone });

    expect({ code, lines: ctx.lines.slice(1) }).toStrictEqual({
      code: 0,
      lines: [
        expect.stringMatching(/^warning: no rules are in force/u),
        expect.stringMatching(/^running /u),
        expect.stringMatching(/^stopped; closed /u),
      ],
    });
  },
);

test("it removes none of a running host's sandboxes when a second start finds its store held", async () => {
  const ctx = setupTest();

  await ctx.run(['install'], Promise.resolve());

  const stop = Promise.withResolvers<void>();
  const first = ctx.runOnSharedRuntime(['start'], stop.promise, ctx.modelSettings);

  await waitFor(() => {
    expect(ctx.lines.at(-1)).toMatch(/^running /u);
  });

  const removedByFirst = [...ctx.removed];

  const code = await ctx.runOnSharedRuntime(['start'], Promise.resolve(), ctx.modelSettings);

  const removedBySecond = ctx.removed.slice(removedByFirst.length);

  stop.resolve();

  await first;

  expect({ code, removedBySecond, refusal: ctx.lines.at(-2) }).toStrictEqual({
    code: 1,
    removedBySecond: [],
    refusal: expect.stringMatching(/^refused model: another model broker answers on /u),
  });
});

test("it removes only its own installation's sandboxes when a host on another store shares the runtime", async () => {
  const ctx = setupTest();
  const otherStore = join(dirname(ctx.env.NIXIE_DATA_PATH), 'orchard', 'nixie.db');

  mkdirSync(dirname(otherStore));

  await ctx.run(['install'], Promise.resolve());
  await ctx.run(['install'], Promise.resolve(), { NIXIE_DATA_PATH: otherStore });

  const stop = Promise.withResolvers<void>();
  const first = ctx.runOnSharedRuntime(['start'], stop.promise, ctx.modelSettings);

  await waitFor(() => {
    expect(ctx.lines.at(-1)).toMatch(/^running /u);
  });

  const firstID = ctx.lines.at(-1)?.slice('running '.length);

  await ctx.runOnSharedRuntime(['start'], Promise.resolve(), {
    ...ctx.modelSettings,
    NIXIE_DATA_PATH: otherStore,
  });

  stop.resolve();

  await first;

  const secondID = ctx.lines
    .find((line) => line.startsWith('running ') && !line.endsWith(firstID ?? ''))
    ?.slice('running '.length);

  expect(ctx.removed).toStrictEqual([
    `model-guest-${firstID ?? ''}`,
    `code-run-${firstID ?? ''}`,
    `model-guest-${secondID ?? ''}`,
    `code-run-${secondID ?? ''}`,
  ]);
});
