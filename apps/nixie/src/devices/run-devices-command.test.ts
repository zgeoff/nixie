import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { HostActionAnswer } from '@heynixie/contract/host';
import { createTestAuthenticator } from '@heynixie/devices/test-utils';
import type { LongHostAnswer } from '@heynixie/local-server';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { runHostAction } from '../host/run-host-action.ts';
import { systemIDs } from '../start/system-ids.ts';
import { signInDevice } from '../start/test-utils/sign-in-device.ts';
import { startInlineNixie } from '../start/test-utils/start-inline-nixie.ts';
import { writeInstalledStore } from '../test-utils/write-installed-store.ts';
import type { DevicesArgs } from './parse-devices-args.ts';
import { runDevicesCommand } from './run-devices-command.ts';

async function setupTest() {
  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  const folder = mkdtempSync(join(tmpdir(), 'nixie-devices-commands-'));

  stack.defer(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const installed = await writeInstalledStore(folder);

  const started = await startInlineNixie(
    { ...installed, homeZone: 'UTC' },
    {
      clock: systemClock,
      ids: systemIDs,
      log: throwHookFailure,
      origin: 'https://nixie.example',
    },
  );

  invariant(started.kind === 'started', 'the host did not start');

  const nixie = started.nixie;

  stack.defer(async () => {
    await nixie.stop({ graceMs: 0 });
  });

  const lines: string[] = [];

  return {
    nixie,
    lines,
    run: (parsed: DevicesArgs) =>
      runDevicesCommand({
        parsed,
        socketPath: '/shed/nixie.db.host.sock',
        print: (line) => {
          lines.push(line);
        },
        requestAction: async (action) => {
          const answer = await runHostAction(nixie.hostCommands, action);

          invariant(answer !== null, `no host command runs ${action.operation}`);

          return { kind: 'answered', answer };
        },
      }),
    signIn: (deviceName: string) => signInDevice(nixie, deviceName),

    // adds a passkey to a browser that has just signed in
    addPasskey: async (sessionID: string, label: string) => {
      const begun = await nixie.devices.passkeys.begin({
        sessionID,
        by: { kind: 'sign-in-code' },
        endsOthers: false,
      });

      invariant(begun.kind === 'begun', `no passkey was begun: ${JSON.stringify(begun)}`);

      const authenticator = await createTestAuthenticator();

      const finished = await nixie.devices.passkeys.finish({
        sessionID,
        clientActionID: `add ${label}`,
        response: await authenticator.register(begun.options),
        label,
      });

      invariant(finished.kind === 'added', `no passkey was added: ${JSON.stringify(finished)}`);

      return finished.passkeyID;
    },
  };
}

test('it removes a passkey with nobody signed in, and asks nothing', async () => {
  const ctx = await setupTest();
  const laptop = await ctx.signIn('Laptop');
  const passkeyID = await ctx.addPasskey(laptop.sessionID, 'Lost phone');

  await ctx.nixie.hostCommands.act('devices.sign-out-all', {});

  const codes = [
    await ctx.run({ kind: 'list-sessions' }),
    await ctx.run({ kind: 'revoke-passkey', passkeyID }),
    await ctx.run({ kind: 'list-passkeys' }),
  ];

  const questions = await ctx.nixie.you.act('kernel.questions', {});

  const printed: unknown = JSON.parse(`[${ctx.lines.join(',')}]`);

  expect({ codes, printed, questions }).toStrictEqual({
    codes: [0, 0, 0],
    printed: [
      [],
      { passkeyID, endedAtMs: expect.any(Number) },
      [expect.objectContaining({ passkeyID, label: 'Lost phone', endedAtMs: expect.any(Number) })],
    ],
    questions: expect.objectContaining({ kind: 'done', value: [] }),
  });
});

test.each<[string, DevicesArgs]>([
  [
    'refused: No signed-in device has that session ID.',
    { kind: 'rename-session', sessionID: 'missing', deviceName: 'Hall tablet' },
  ],
  ['refused: No passkey has that ID.', { kind: 'revoke-passkey', passkeyID: 'missing' }],
])('it prints "%s" for an ID that nixie never gave', async (line, parsed) => {
  const ctx = await setupTest();
  const code = await ctx.run(parsed);

  expect({ code, lines: ctx.lines }).toStrictEqual({ code: 1, lines: [line] });
});

test.each<[string, LongHostAnswer<HostActionAnswer>]>([
  [
    'refused asked: your rules ask before this, so nixie asks you in the web app',
    { kind: 'answered', answer: { kind: 'asked' } },
  ],
  [
    'refused not-running: no nixie answers at /shed/nixie.db.host.sock; run nixie start first',
    { kind: 'not-running', detail: 'no socket' },
  ],
  [
    'refused cut-off: nixie stopped answering, and may have done it: socket closed',
    { kind: 'cut-off', detail: 'socket closed' },
  ],
])('it prints "%s" and exits 1', async (line, requested) => {
  const lines: string[] = [];

  const code = await runDevicesCommand({
    parsed: { kind: 'revoke-passkey', passkeyID: 'passkey-1' },
    requestAction: () => Promise.resolve(requested),
    socketPath: '/shed/nixie.db.host.sock',
    print: (text) => {
      lines.push(text);
    },
  });

  expect({ code, lines }).toStrictEqual({ code: 1, lines: [line] });
});

test('it prints how to call a command, asks nixie nothing and exits 2', async () => {
  const lines: string[] = [];

  const code = await runDevicesCommand({
    parsed: { kind: 'usage', line: 'nixie sessions takes no argument' },
    requestAction: () => Promise.reject(new Error('no test asked for this')),
    socketPath: '/shed/nixie.db.host.sock',
    print: (text) => {
      lines.push(text);
    },
  });

  expect({ code, lines }).toStrictEqual({ code: 2, lines: ['nixie sessions takes no argument'] });
});
