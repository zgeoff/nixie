import { expect, onTestFinished, spyOn, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFakeCodeRuntime } from '@heynixie/code/test-utils';
import { defineFeature } from '@heynixie/kernel';
import { buildImpPort } from '@heynixie/sandbox-imp';
import { startHostImpd } from '@heynixie/sandbox-imp/test-utils';
import { secrets } from '@heynixie/secrets';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { writeInstalledStore } from '../test-utils/write-installed-store.ts';
import { systemIDs } from './system-ids.ts';
import { startTestNixie } from './test-utils/start-test-nixie.ts';

// The standard distribution with a code image, on the code feature's fake runtime, with one more
// feature that keeps a secret in the vault.
async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'nixie-sandbox-warnings-'));

  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  stack.defer(() => rm(folder, { recursive: true, force: true }));

  const warn = spyOn(console, 'warn').mockImplementation(() => {});

  stack.defer(() => {
    warn.mockRestore();
  });

  const runtime = createFakeCodeRuntime(() => ({ stdout: '42 herons counted' }));

  const kit = defineFeature<object>()({
    name: 'shed',
    subjects: {},
    migrations: [],
    uses: {
      tokens: secrets.use({
        type: 'token',
        sites: {
          origins: ['https://shed.test'],
          methods: ['GET'],
          placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
        },
      }),
    },
  });

  const store = await writeInstalledStore(folder);

  const started = await startTestNixie({
    config: { ...store, zone: 'UTC' },
    deps: {
      clock: systemClock,
      ids: systemIDs,
      onCommitHookError: (error) => {
        throw error;
      },
      code: { runtime: runtime.runtime, image: 'code-test' },
    },
    add: () => ({ features: [kit.feature({ operations: {} })], rows: {} }),
  });

  invariant(started.kind === 'started', `the host did not start: ${JSON.stringify(started)}`);

  const nixie = started.nixie;

  stack.defer(async () => {
    await nixie.stop({ graceMs: 0 });
  });

  return {
    runtime,
    readLines: () => warn.mock.calls.map((call) => call.join(' ')),
    putSecret: (value: string) =>
      nixie.host.writePorts((wired) =>
        kit.uses.tokens.put({ wired }, { value, label: 'the shed' }),
      ),
    runProgram: (program: string) =>
      nixie.host
        .capability(nixie.actors.assistant, ['code.run'])
        .act('code.run', { language: 'bash', program }),
  };
}

test("it prints the kind, the sandbox and the reason of a create that failed, without impd's token", async () => {
  const ctx = await setupTest();
  const imp = await startHostImpd();

  const port = buildImpPort({ url: imp.impd.url, token: 'bean42' });

  imp.impd.fail('imps/create', {
    code: 'PRECONDITION_FAILED',
    status: 412,
    message: 'no room for bean42',
  });

  const ids: string[] = [];

  ctx.runtime.at = (moment, id) => {
    if (moment !== 'create') {
      return Promise.resolve();
    }

    ids.push(id);

    return port.createImp({
      name: 'shed',
      image: 'code-test',
      vcpus: 1,
      memoryMib: 256,
      diskMib: 1024,
      labels: {},
      policy: 'none',
    });
  };

  await ctx.runProgram('seq 3');

  expect(ctx.readLines()).toStrictEqual([
    `sandbox warning: could not create the code.run sandbox ${String(ids[0])}: impd refused the create: PRECONDITION_FAILED no room for [secret removed]`,
  ]);
});

test('it prints the step and the code of a run that broke, without the program, its output and a secret that the error quotes', async () => {
  const ctx = await setupTest();

  const program = 'grep --count shed-door-4417 ponds.txt';

  await ctx.putSecret('shed-door-4417-secret');

  const runCommand = ctx.runtime.exec;

  ctx.runtime.exec = (command, files, signal) =>
    command.argv[0] === 'find'
      ? Promise.reject(
          Object.assign(
            new Error(`lost "${program}" after "42 herons counted" with shed-door-4417-secret`),
            { code: 'ECONNRESET' },
          ),
        )
      : runCommand(command, files, signal);

  const result = await ctx.runProgram(program);

  expect({ result, lines: ctx.readLines() }).toStrictEqual({
    result: {
      kind: 'refused',
      actionID: expect.any(String),
      refusal: {
        kind: 'refused',
        message:
          'nixie could not finish the code run in its sandbox. A second call starts a new one.',
      },
    },
    lines: [
      expect.stringMatching(
        /^sandbox warning: a code run broke in the code\.run sandbox [\da-f-]{36} while it copied its files out: ECONNRESET$/u,
      ),
    ],
  });
});
