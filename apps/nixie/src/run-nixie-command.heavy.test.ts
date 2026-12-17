import { expect, onTestFinished, test } from 'bun:test';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CODE_RUN_OWNER } from '@heynixie/code';
import { buildMessagesStream, buildScriptedFetch } from '@heynixie/model-provider/test-utils';
import type { ScriptedRequest } from '@heynixie/model-provider/test-utils';
import type { SandboxAdapter } from '@heynixie/sandbox';
import { TEST_IMAGE, setupTestSandboxes } from '@heynixie/sandbox/test-utils';
import { openBusyReader } from '@heynixie/store-sqlite/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import type { ModelHostPorts } from './model-guest/start-model-from-settings.ts';
import { MODEL_GUEST_OWNER } from './model-guest/start-model-sandboxes.ts';
import { writeReleaseBundle } from './release/write-release-bundle.ts';
import { runNixieCommand } from './run-nixie-command.ts';
import { startNixie } from './start-nixie.ts';
import { buildServedClient } from './test-utils/build-served-client.ts';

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
  const crashChild = join(import.meta.dir, 'test-utils', 'run-crash-child.ts');

  const setReminderAndStop = async (text: string) => {
    const host = await startNixie({ dataPath, rootKeyPath });

    invariant(host.kind === 'running', 'the host did not start');

    const owner = host.actors().find((actor) => actor.role === 'owner');

    invariant(owner, 'no owner actor');

    const set = await host
      .client(owner)
      .call('reminders.set', { text, dueAtMs: Date.now() + 3_600_000 });

    invariant(set.kind === 'done' && set.value.kind === 'set', 'the reminder was not set');

    await host.stop();

    return set.value.reminderID;
  };

  // Forgets the reminder in a child whose store never scrubs, so the erased bytes stay on disk.
  const forgetThenCrash = async (reminderID: string) => {
    const child = Bun.spawn(
      ['bun', crashChild, 'forget-then-die', dataPath, rootKeyPath, String(Date.now()), reminderID],
      { stdout: 'pipe' },
    );

    await child.exited;
  };

  // Holds a read on the store from a second connection, as a backup or inspection tool would.
  const openReader = () => {
    const reader = openBusyReader(dataPath);

    onTestFinished(() => {
      reader.release();
    });
  };

  // Runs nixie start as main does, with the release build's guest and the code runs in Docker
  // sandboxes in place of impd, and the model's API on a loopback port. Cleanup removes only this
  // installation's labels, so another host's sandboxes on the daemon stay.
  const startWithModel = async (
    rulesText: string,
    settings: Readonly<Record<string, string>> = {},
  ) => {
    const keyPath = join(folder, 'model.key');
    const rulesDir = join(folder, 'rules');

    await writeFile(keyPath, 'orchard-secret-key\n');
    await mkdir(rulesDir, { recursive: true });

    const requests: ScriptedRequest[] = [];

    // The model's side of the turn, picked from the tool results the request carries: run the
    // program, send the file it wrote, then reply. It keeps each request for the test to read.
    const pickAnswer = (url: string, body: string) => {
      requests.push({ url, headers: {}, body });

      const parsed: unknown = JSON.parse(body);
      const text = JSON.stringify(parsed);
      const results = text.split('"type":"tool_result"').length - 1;
      const fileID = /\\"file\\":\\"(?<file>[0-9a-f-]{36})\\"/u.exec(text)?.groups?.['file'];

      if (results === 0) {
        return buildMessagesStream({
          blocks: [
            {
              type: 'tool_use',
              id: 'toolu_run',
              name: 'code_run',
              input: {
                language: 'javascript',
                program:
                  "import { mkdirSync, writeFileSync } from 'node:fs';\nmkdirSync('out', { recursive: true });\nwriteFileSync('out/plan.txt', 'Beans: row 3, by Sat.\\n');\nconsole.log('wrote the bed plan');\n",
              },
            },
          ],
          stopReason: 'tool_use',
        });
      }

      if (results === 1 && fileID !== undefined) {
        return buildMessagesStream({
          blocks: [
            {
              type: 'tool_use',
              id: 'toolu_send',
              name: 'code_send_file',
              input: { file: fileID, caption: 'The bed plan' },
            },
          ],
          stopReason: 'tool_use',
        });
      }

      return buildMessagesStream({
        blocks: [{ type: 'text', text: 'Here is the bed plan.' }],
        stopReason: 'end_turn',
      });
    };

    // The model's API on a loopback port, which the host broker reaches with its own fetch, as it
    // reaches the provider.

    const provider = Bun.serve({
      port: 0,
      hostname: '127.0.0.1',
      fetch: async (request) => {
        const body = await request.text();

        const answer = buildScriptedFetch([pickAnswer(request.url, body)]);

        return answer.send(request.url, { method: 'POST', body });
      },
    });

    onTestFinished(() => provider.stop(true));

    // The release build's own guest, which the image ships beside the bundled command.
    const bundleDir = join(folder, 'bundle');

    await writeReleaseBundle(bundleDir);

    const guestBytes = await Bun.file(join(bundleDir, 'model-guest.js')).arrayBuffer();

    // Docker sandboxes in place of impd: the guests as the image's own user, and each code run as
    // root, as the code image's VM runs it before it drops to the run user.
    const images = new Map<string, string>();

    const opened: SandboxAdapter[] = [];

    const modelPorts: ModelHostPorts = {
      openSandboxes: async (toolTarget) => {
        const guests = await setupTestSandboxes(toolTarget);

        const runs = await setupTestSandboxes(toolTarget, {
          writablePaths: ['/work', '/opt/nixie'],
        });

        const pick = (owner: string) =>
          (owner.startsWith(`${CODE_RUN_OWNER}-`) ? runs : guests).adapter;

        opened.push(guests.adapter, runs.adapter);

        return {
          addImage: (image) => {
            images.set(image.name, image.ref);

            return Promise.resolve();
          },
          create: (spec) =>
            pick(spec.owner).create({ ...spec, image: images.get(spec.image) ?? spec.image }),
          removeOwned: (owner) => pick(owner).removeOwned(owner),
          checkRuntime: (signal) => guests.adapter.checkRuntime(signal),
        };
      },
      readGuestScript: () => Promise.resolve(new Uint8Array(guestBytes)),
    };

    const startEnv = {
      ...env,
      NIXIE_PORT: '0',
      NIXIE_RULES_DIR: rulesDir,
      NIXIE_MODEL_API: 'anthropic-messages',
      NIXIE_MODEL: 'claude-haiku-5-5',
      NIXIE_MODEL_BASE_URL: `http://127.0.0.1:${String(provider.port)}/anthropic`,
      NIXIE_MODEL_EFFORT: 'medium',
      NIXIE_MODEL_KEY_PATH: keyPath,
      NIXIE_MODEL_CONTEXT_WINDOW: '200000',
      NIXIE_IMPD_URL: 'http://127.0.0.1:9',
      NIXIE_IMPD_TOKEN_PATH: join(folder, 'impd.token'),
      NIXIE_MODEL_IMAGE: TEST_IMAGE,
      NIXIE_CODE_IMAGE: TEST_IMAGE,
      ...settings,
    };

    const print = (line: string) => {
      lines.push(line);
    };

    await writeFile(join(rulesDir, 'owner.yaml'), rulesText);

    const installed = await runNixieCommand({
      argv: ['install'],
      fetch,
      env: startEnv,
      print,
      stopRequested: Promise.resolve(),
    });

    invariant(installed === 0, `the install was refused: ${lines.join('\n')}`);

    const stop = Promise.withResolvers<void>();

    const exit = runNixieCommand({
      argv: ['start'],
      fetch,
      env: startEnv,
      print,
      stopRequested: stop.promise,
      modelPorts,
    });

    onTestFinished(async () => {
      stop.resolve();

      await exit;

      const installationID = lines
        .find((line) => line.startsWith('running '))
        ?.slice('running '.length);

      for (const adapter of opened) {
        await adapter.removeOwned(`${CODE_RUN_OWNER}-${installationID ?? ''}`);
        await adapter.removeOwned(`${MODEL_GUEST_OWNER}-${installationID ?? ''}`);
      }
    });

    const url = await waitFor(() => {
      const serving = lines.find((line) => line.startsWith('serving '));

      invariant(serving !== undefined, `nixie does not serve yet: ${lines.join('\n')}`);

      return serving.slice('serving '.length);
    });

    // The owner's device, enrolled with the code nixie enrol-code prints.
    await runNixieCommand({
      argv: ['enrol-code'],
      fetch,
      env: startEnv,
      print,
      stopRequested: Promise.resolve(),
    });

    const code = /^enrolment code (?<code>\S+),/u.exec(lines.at(-1) ?? '')?.groups?.['code'];

    invariant(code !== undefined, 'nixie enrol-code printed no code');

    const enrolled = await buildServedClient(url, null).sessions.enrol({
      clientActionID: crypto.randomUUID(),
      code,
      deviceName: 'Test laptop',
      tokenDelivery: 'bearer',
    });

    invariant(enrolled.token !== undefined, 'the enrolment sent no bearer token');

    return {
      served: buildServedClient(url, enrolled.token),
      requests,
      stop: () => {
        stop.resolve();

        return exit;
      },
    };
  };

  return {
    lines,
    startWithModel,
    setReminderAndStop,
    forgetThenCrash,
    openReader,
    run: (argv: readonly string[], stopRequested: Promise<void>) =>
      runNixieCommand({
        argv,
        fetch,
        env,
        print: (line) => {
          lines.push(line);
        },
        stopRequested,
      }),
    runMain: (argv: readonly string[]) =>
      Bun.spawn(['bun', join(import.meta.dir, 'main.ts'), ...argv], {
        env: { ...process.env, ...env },
        stdout: 'pipe',
        timeout: 30_000,
      }),
    socketPath: `${dataPath}.host.sock`,
  };
}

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
    output: expect.stringMatching(
      /^warning: no rules are in force[^\n]*\nrunning [0-9a-f-]{36}\nstopped; closed .*store/u,
    ),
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
    askedText: expect.stringMatching(/^enrolment code [A-Z0-9-]+, works once until \d{4}-/u),
    hostCode: 0,
    lateCode: 1,
    lateText: expect.stringMatching(/^refused not-running: no nixie answers at /u),
  });
});

test('it refuses an operator code as not-running when a crashed nixie left its socket behind', async () => {
  const ctx = setupTest();
  const socketPath = ctx.socketPath;

  // A process that listens on the socket and dies without closing it, as a crashed host does.
  const listener = Bun.spawn(
    [
      'bun',
      '-e',
      'Bun.listen({ unix: process.argv[1], socket: { data() {} } }); console.log("ready"); setInterval(() => {}, 1000);',
      socketPath,
    ],
    { stdout: 'pipe' },
  );

  await listener.stdout.getReader().read();

  listener.kill('SIGKILL');

  await listener.exited;

  const isLeft = existsSync(socketPath);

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

  // A listener that takes the connection and never replies, as a hung process would.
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

test('it reports cleanup pending and exits 1 when a reader blocks the scrub until stop', async () => {
  const ctx = setupTest();

  await ctx.run(['install'], Promise.resolve());

  const reminderID = await ctx.setReminderAndStop('quartz-heron-4471');

  await ctx.forgetThenCrash(reminderID);

  ctx.openReader();

  const code = await ctx.run(['start'], Promise.resolve());

  expect({ code, last: ctx.lines.at(-1) }).toStrictEqual({
    code: 1,
    last: expect.stringMatching(/^cleanup pending: forgotten bytes may remain in /u),
  });
});

test("it runs the model's program in a code sandbox through nixie start, and shows the owner the file it sent, over the served API", async () => {
  const ctx = setupTest();

  const host = await ctx.startWithModel(
    'allow-code:\n  outcome: allow\n  tools: [code.run, code.send-file]\n',
  );

  await host.served.conversation.send({
    clientMessageID: crypto.randomUUID(),
    text: 'Write me the bed plan as a file.',
  });

  const read = await waitFor(
    async () => {
      const page = await host.served.conversation.read({});

      const last = page.messages.at(-1);

      invariant(
        last?.state === 'present' && last.text === 'Here is the bed plan.',
        'the model has not replied yet',
      );

      return page;
    },
    { timeoutMs: 120_000 },
  );

  const sent = read.messages.find((message) => message.from === 'sender');

  invariant(sent?.state === 'present' && sent.file !== undefined, 'no file was sent');

  const served = await host.served.files.read({ file: sent.file.file });
  const servedText = await served.text();
  const exitCode = await host.stop();

  expect({
    texts: read.messages.map((message) => [
      message.from,
      message.state === 'present' ? message.text : null,
    ]),
    file: sent.file,
    served: { type: served.type, name: served.name, text: servedText },
    isStdoutReturned: host.requests.some((request) => request.body.includes('wrote the bed plan')),
    exitCode,
  }).toStrictEqual({
    texts: [
      ['owner', 'Write me the bed plan as a file.'],
      ['sender', 'The bed plan'],
      ['assistant', 'Here is the bed plan.'],
    ],
    file: { file: expect.any(String), name: 'plan.txt', bytes: 22, mediaType: 'text/plain' },
    served: { type: 'application/octet-stream', name: 'plan.txt', text: 'Beans: row 3, by Sat.\n' },
    isStdoutReturned: true,
    exitCode: 0,
  });
});

test('it runs the model with no code tools through nixie start when no code image is set', async () => {
  const ctx = setupTest();

  const host = await ctx.startWithModel(
    'allow-code:\n  outcome: allow\n  tools: [code.run, code.send-file]\n',
    {
      NIXIE_CODE_IMAGE: '',
    },
  );

  await host.served.conversation.send({
    clientMessageID: crypto.randomUUID(),
    text: 'Write me the bed plan as a file.',
  });

  const read = await waitFor(
    async () => {
      const page = await host.served.conversation.read({});

      const last = page.messages.at(-1);

      invariant(last?.from === 'assistant', 'the model has not replied yet');

      return page;
    },
    { timeoutMs: 120_000 },
  );

  const [first] = host.requests;

  expect({
    texts: read.messages.map((message) => [
      message.from,
      message.state === 'present' ? message.text : null,
    ]),
    hasCodeTools:
      first?.body.includes('"code_run"') === true ||
      first?.body.includes('"code_send_file"') === true,
    hasMemoryTools: first?.body.includes('"memory_remember"'),
  }).toStrictEqual({
    texts: [
      ['owner', 'Write me the bed plan as a file.'],
      ['assistant', 'Here is the bed plan.'],
    ],
    hasCodeTools: false,
    hasMemoryTools: true,
  });
});
