import { expect, onTestFinished, test } from 'bun:test';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createConnection } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildNixieClient, clientHeaderName } from '@heynixie/contract';
import { listOwnerSchemas } from '@heynixie/kernel';
import { startImpSandboxes } from '@heynixie/sandbox-imp';
import { startFakeImp } from '@heynixie/sandbox-imp/test-utils';
import { buildOwner } from '@heynixie/storage';
import { openSqliteStore } from '@heynixie/store-sqlite';
import { systemClock } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import type { ModelHostPorts } from './model-guest/start-model-from-settings.ts';
import { runNixieCommand } from './run-nixie-command.ts';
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

  const run = (
    argv: readonly string[],
    stopRequested: Promise<void>,
    extraEnv: Readonly<Record<string, string>> = {},
    modelPorts?: ModelHostPorts,
  ) =>
    runNixieCommand({
      argv,
      fetch,
      env: { ...env, ...extraEnv },
      print: (line) => {
        lines.push(line);
      },
      stopRequested,
      ...(modelPorts === undefined ? {} : { modelPorts }),
    });

  // Runs nixie start in this process on a free port, and stops it when the test ends.
  const startServed = async () => {
    const stop = Promise.withResolvers<void>();
    const exit = run(['start'], stop.promise, { NIXIE_PORT: '0' });

    onTestFinished(async () => {
      stop.resolve();

      await exit;
    });

    const url = await waitFor(() => {
      const serving = lines.find((line) => line.startsWith('serving '));

      invariant(serving !== undefined, `nixie does not serve yet: ${lines.join('\n')}`);

      return serving.slice('serving '.length);
    });

    return {
      url,
      stop: () => {
        stop.resolve();

        return exit;
      },
    };
  };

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
    run,
    startServed,
    folder,

    // The installation's own ID, read by a host that then stops.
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
    buildClient: (url: string, token: string | null) =>
      buildNixieClient({
        baseURL: url,
        fetch: (input, init) => fetch(input, init),
        headers: {
          [clientHeaderName]: 'test',
          ...(token === null ? {} : { authorization: `Bearer ${token}` }),
        },
      }),

    // Runs nixie start with the model's settings, its sandboxes on a fake impd, and resolves the
    // exit code once start returns.
    runModelled: async (extraEnv: Readonly<Record<string, string>>) => {
      const imp = await startFakeImp();

      return run(
        ['start'],
        Promise.resolve(),
        {
          NIXIE_MODEL_API: 'anthropic-messages',
          NIXIE_MODEL: 'garden-model-1',
          NIXIE_MODEL_BASE_URL: 'https://models.example.test',
          NIXIE_MODEL_EFFORT: 'medium',
          NIXIE_MODEL_KEY_PATH: join(folder, 'model.key'),
          NIXIE_MODEL_CONTEXT_WINDOW: '200000',
          NIXIE_IMPD_URL: 'http://127.0.0.1:9',
          NIXIE_IMPD_TOKEN_PATH: join(folder, 'impd.token'),
          NIXIE_MODEL_IMAGE: `guest@sha256:${'a'.repeat(64)}`,
          ...extraEnv,
        },
        {
          openSandboxes: (toolTarget) =>
            Promise.resolve(
              startImpSandboxes({ port: imp.port, toolTarget, guestToolPort: imp.guestToolPort }),
            ),
          readGuestScript: () => Promise.resolve(new Uint8Array(8)),
        },
      );
    },

    // Runs nixie start with the model's settings on a fake impd until the test ends, and resolves
    // once it says it runs the store at NIXIE_DATA_PATH.
    startModelled: async (extraEnv: Readonly<Record<string, string>>) => {
      const imp = await startFakeImp();

      const stop = Promise.withResolvers<void>();
      const startedDataPath = extraEnv['NIXIE_DATA_PATH'] ?? dataPath;

      const exit = run(
        ['start'],
        stop.promise,
        {
          NIXIE_MODEL_API: 'anthropic-messages',
          NIXIE_MODEL: 'garden-model-1',
          NIXIE_MODEL_BASE_URL: 'https://models.example.test',
          NIXIE_MODEL_EFFORT: 'medium',
          NIXIE_MODEL_KEY_PATH: join(folder, 'model.key'),
          NIXIE_MODEL_CONTEXT_WINDOW: '200000',
          NIXIE_IMPD_URL: 'http://127.0.0.1:9',
          NIXIE_IMPD_TOKEN_PATH: join(folder, 'impd.token'),
          NIXIE_MODEL_IMAGE: `guest@sha256:${'a'.repeat(64)}`,
          ...extraEnv,
        },
        {
          openSandboxes: (toolTarget) =>
            Promise.resolve(
              startImpSandboxes({ port: imp.port, toolTarget, guestToolPort: imp.guestToolPort }),
            ),
          readGuestScript: () => Promise.resolve(new Uint8Array(8)),
        },
      );

      onTestFinished(async () => {
        stop.resolve();

        await exit;
      });

      await waitFor(() => {
        expect(lines).toContain(`running ${startedDataPath}`);
      });
    },

    // Reads whether anything still listens on the model broker's socket beside a store.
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

    // Opens the store as a new host would, and closes it again, so a store left locked shows.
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
    runMain: (argv: readonly string[]) =>
      Bun.spawn(['bun', join(import.meta.dir, 'main.ts'), ...argv], {
        env: { ...process.env, ...env },
        stdout: 'pipe',
        timeout: 30_000,
      }),
  };
}

test('it signs a browser in with the code nixie enrol-code prints, lists your operations, and stops cleanly', async () => {
  const ctx = setupTest();

  await ctx.run(['install'], Promise.resolve());

  const served = await ctx.startServed();

  await ctx.run(['enrol-code'], Promise.resolve());

  const code = /^enrolment code (?<code>\S+),/u.exec(ctx.lines.at(-1) ?? '')?.groups?.['code'];

  invariant(code !== undefined, 'nixie enrol-code printed no code');

  const enrolled = await ctx.buildClient(served.url, null).session.enrol({
    clientActionID: 'enrol-laptop',
    code,
    deviceName: 'Laptop',
    tokenDelivery: 'bearer',
  });

  invariant(enrolled.token !== undefined, 'the enrolment sent no bearer token');

  const listed = await ctx.buildClient(served.url, enrolled.token).list({});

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

  await ctx.run(['install'], Promise.resolve());

  const served = await ctx.startServed();

  await ctx.run(['enrol-code'], Promise.resolve());

  const code = /^enrolment code (?<code>\S+),/u.exec(ctx.lines.at(-1) ?? '')?.groups?.['code'];

  invariant(code !== undefined, 'nixie enrol-code printed no code');

  const enrolled = await ctx.buildClient(served.url, null).session.enrol({
    clientActionID: 'enrol-laptop',
    code,
    deviceName: 'Laptop',
    tokenDelivery: 'bearer',
  });

  invariant(enrolled.token !== undefined, 'the enrolment sent no bearer token');

  const current = await ctx.buildClient(served.url, enrolled.token).session.current({});

  expect(current).toStrictEqual({
    sessionID: enrolled.sessionID,
    actor: { id: expect.any(String), label: 'you' },
  });
});

test('it refuses to follow from a seq past the head of the log', async () => {
  const ctx = setupTest();

  await ctx.run(['install'], Promise.resolve());

  const served = await ctx.startServed();

  await ctx.run(['enrol-code'], Promise.resolve());

  const code = /^enrolment code (?<code>\S+),/u.exec(ctx.lines.at(-1) ?? '')?.groups?.['code'];

  invariant(code !== undefined, 'nixie enrol-code printed no code');

  const enrolled = await ctx.buildClient(served.url, null).session.enrol({
    clientActionID: 'enrol-laptop',
    code,
    deviceName: 'Laptop',
    tokenDelivery: 'bearer',
  });

  invariant(enrolled.token !== undefined, 'the enrolment sent no bearer token');

  const followed = await (async () => {
    const stream = await ctx
      .buildClient(served.url, enrolled.token ?? '')
      .follow({ afterSeq: 1_000_000 });

    for await (const event of stream) {
      return event;
    }

    return null;
  })().catch((error: unknown) => error);

  expect(followed).toMatchObject({ code: 'NOT_FOUND' });
});

test('it starts an installed store, stops on SIGTERM and exits 0', async () => {
  const ctx = setupTest();

  await ctx.run(['install'], Promise.resolve());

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

test('it prints an operator code from a running nixie process, and refuses once that process stops', async () => {
  const ctx = setupTest();

  await ctx.run(['install'], Promise.resolve());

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

  const code = await ctx.run(['enrol-code'], Promise.resolve());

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

test('it gives up on a socket that never answers, and says no nixie answers', async () => {
  const ctx = setupTest();
  const silent = Bun.listen({ unix: ctx.socketPath, socket: { data: () => void 0 } });

  onTestFinished(() => {
    silent.stop(true);
  });

  const startedAtMs = Date.now();

  const code = await ctx.run(['enrol-code'], Promise.resolve());

  expect({ code, lines: ctx.lines, isBounded: Date.now() - startedAtMs < 10_000 }).toStrictEqual({
    code: 1,
    lines: [expect.stringMatching(/^refused not-running: no nixie answers at /u)],
    isBounded: true,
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

  await ctx.run(['install'], Promise.resolve());

  const ruleID = await ctx.writeRuleAndStop('quartz-heron-4471');
  const sealed = await ctx.readSealedPayload(ruleID);

  await ctx.openReader();

  const crashed = await ctx.forgetThenCrash(ruleID);

  invariant(ctx.readStoreBytes().includes(sealed), 'the crash left no sealed bytes');

  const code = await ctx.run(['start'], Promise.resolve());

  const holdsSealed = ctx.readStoreBytes().includes(sealed);

  const forget = await ctx.readForgetState(ruleID);

  expect({ crashed, code, lines: ctx.lines.slice(1), holdsSealed, forget }).toStrictEqual({
    crashed: { signal: 'SIGKILL', output: 'scrub-reached\n' },
    code: 1,
    lines: [
      expect.stringMatching(/^running /u),
      expect.stringMatching(/^stop error: scrub: /u),
      'stopped',
    ],
    holdsSealed: true,
    forget: { isErased: true, hasPayload: false },
  });
});

test("it starts the model from its settings, removes its own installation's leftover guests, and stops it with the host", async () => {
  const ctx = setupTest();

  const imp = await startFakeImp();

  const openSandboxes = () =>
    startImpSandboxes({
      port: imp.port,
      toolTarget: () => ({ path: join(ctx.folder, 'tools.sock') }),
      guestToolPort: imp.guestToolPort,
    });

  const leaveGuest = (owner: string) =>
    openSandboxes().create({
      image: 'nixie-model-guest',
      owner,
      limits: { vcpus: 1, memoryMiB: 256, diskMiB: 1024 },
      toolRoute: false,
    });

  await ctx.run(['install'], Promise.resolve());

  const installationID = await ctx.readInstallationID();

  await leaveGuest(`model-guest-${installationID}`);

  const otherGuest = await leaveGuest('model-guest-9e41c7b2-0a6d-4f38-8b15-3c7d2e9f1a64');

  const stop = Promise.withResolvers<void>();

  const exit = ctx.run(
    ['start'],
    stop.promise,
    {
      NIXIE_MODEL_API: 'anthropic-messages',
      NIXIE_MODEL: 'garden-model-1',
      NIXIE_MODEL_BASE_URL: 'https://models.example.test',
      NIXIE_MODEL_EFFORT: 'medium',
      NIXIE_MODEL_KEY_PATH: join(ctx.folder, 'model.key'),
      NIXIE_MODEL_CONTEXT_WINDOW: '200000',
      NIXIE_IMPD_URL: 'http://127.0.0.1:9',
      NIXIE_IMPD_TOKEN_PATH: join(ctx.folder, 'impd.token'),
      NIXIE_MODEL_IMAGE: `guest@sha256:${'a'.repeat(64)}`,
    },
    {
      openSandboxes: (toolTarget) =>
        Promise.resolve(
          startImpSandboxes({ port: imp.port, toolTarget, guestToolPort: imp.guestToolPort }),
        ),
      readGuestScript: () => Promise.resolve(new Uint8Array(8)),
    },
  );

  await waitFor(() => {
    expect(ctx.lines.some((line) => line.startsWith('running '))).toBe(true);
  });

  const imps = await imp.impd.client.imps.list();

  stop.resolve();

  const code = await exit;

  expect({
    code,
    adds: imp.imageAdds.map((image) => [image.name, image.ref]),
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

  await ctx.run(['install'], Promise.resolve());

  writeFileSync(join(ctx.folder, 'root.key'), crypto.getRandomValues(new Uint8Array(32)));

  const code = await ctx.runModelled({});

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

  await ctx.run(['install'], Promise.resolve());

  // A folder at the socket's path, which nixie never removes.
  mkdirSync(ctx.socketPath);

  const code = await ctx.runModelled({});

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

test('it stops the host socket, the host and the model when the port is taken', async () => {
  const ctx = setupTest();

  await ctx.run(['install'], Promise.resolve());

  const taken = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response('taken') });

  onTestFinished(async () => {
    await taken.stop(true);
  });

  const code = await ctx.runModelled({ NIXIE_PORT: String(taken.port) });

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

  await ctx.run(['install'], Promise.resolve());
  await ctx.startModelled({});

  const code = await ctx.runModelled({});

  expect({ code, line: ctx.lines.at(-1), broker: await ctx.probeModelBroker() }).toStrictEqual({
    code: 1,
    line: expect.stringMatching(/^refused store-locked: /u),
    broker: 'listening',
  });
});

test('it stops the host and the model, frees the store and exits 1 when removing its leftover guests fails', async () => {
  const ctx = setupTest();

  const imp = await startFakeImp();

  await ctx.run(['install'], Promise.resolve());

  const installationID = await ctx.readInstallationID();

  await startImpSandboxes({
    port: imp.port,
    toolTarget: () => ({ path: join(ctx.folder, 'tools.sock') }),
    guestToolPort: imp.guestToolPort,
  }).create({
    image: 'nixie-model-guest',
    owner: `model-guest-${installationID}`,
    limits: { vcpus: 1, memoryMiB: 256, diskMiB: 1024 },
    toolRoute: false,
  });

  imp.removalsToRefuse = 1;

  const code = await ctx.run(
    ['start'],
    Promise.resolve(),
    {
      NIXIE_MODEL_API: 'anthropic-messages',
      NIXIE_MODEL: 'garden-model-1',
      NIXIE_MODEL_BASE_URL: 'https://models.example.test',
      NIXIE_MODEL_EFFORT: 'medium',
      NIXIE_MODEL_KEY_PATH: join(ctx.folder, 'model.key'),
      NIXIE_MODEL_CONTEXT_WINDOW: '200000',
      NIXIE_IMPD_URL: 'http://127.0.0.1:9',
      NIXIE_IMPD_TOKEN_PATH: join(ctx.folder, 'impd.token'),
      NIXIE_MODEL_IMAGE: `guest@sha256:${'a'.repeat(64)}`,
    },
    {
      openSandboxes: (toolTarget) =>
        Promise.resolve(
          startImpSandboxes({ port: imp.port, toolTarget, guestToolPort: imp.guestToolPort }),
        ),
      readGuestScript: () => Promise.resolve(new Uint8Array(8)),
    },
  );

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
  const secondDataPath = join(ctx.folder, 'second.db');

  await ctx.run(['install'], Promise.resolve());
  await ctx.run(['install'], Promise.resolve(), { NIXIE_DATA_PATH: secondDataPath });
  await ctx.startModelled({});
  await ctx.startModelled({ NIXIE_DATA_PATH: secondDataPath });

  expect({
    first: await ctx.probeModelBroker(),
    second: await ctx.probeModelBroker(secondDataPath),
  }).toStrictEqual({ first: 'listening', second: 'listening' });
});
