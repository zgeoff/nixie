import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTestAuthenticator } from '@heynixie/devices/test-utils';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { startNixieHost } from '../start/start-nixie-host.ts';
import { systemIDs } from '../start/system-ids.ts';
import { signInDevice } from '../start/test-utils/sign-in-device.ts';
import { writeInstalledStore } from '../test-utils/write-installed-store.ts';
import { openDevicesCommands } from './open-devices-commands.ts';

async function setupTest() {
  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  const folder = mkdtempSync(join(tmpdir(), 'nixie-devices-commands-'));

  stack.defer(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const installed = await writeInstalledStore(folder);

  const started = await startNixieHost(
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

  return {
    nixie,
    commands: openDevicesCommands(nixie.hostCommands),
    signIn: (deviceName: string) => signInDevice(nixie, deviceName),

    // adds a passkey to a browser that has just signed in
    addPasskey: async (sessionID: string, label: string) => {
      const begun = await nixie.signedIn.passkeys.begin({
        sessionID,
        by: { kind: 'sign-in-code' },
        endsOthers: false,
      });

      invariant(begun.kind === 'begun', `no passkey was begun: ${JSON.stringify(begun)}`);

      const authenticator = await createTestAuthenticator();

      const finished = await nixie.signedIn.passkeys.finish({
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

  const sessions = await ctx.commands.listSessions();
  const revoked = await ctx.commands.revokePasskey(passkeyID);
  const passkeys = await ctx.commands.listPasskeys();
  const questions = await ctx.nixie.you.act('kernel.questions', {});

  expect({ sessions, revoked, passkeys, questions }).toStrictEqual({
    sessions: { kind: 'done', value: [] },
    revoked: { kind: 'done', value: { endedAtMs: expect.any(Number) } },
    passkeys: {
      kind: 'done',
      value: [
        expect.objectContaining({ passkeyID, label: 'Lost phone', endedAtMs: expect.any(Number) }),
      ],
    },
    questions: expect.objectContaining({ kind: 'done', value: [] }),
  });
});

test('it finds no browser and no passkey by an ID it never gave', async () => {
  const ctx = await setupTest();
  const renamed = await ctx.commands.renameSession('missing', 'Hall tablet');
  const revoked = await ctx.commands.revokePasskey('missing');

  expect({ renamed, revoked }).toStrictEqual({
    renamed: {
      kind: 'refused',
      reason: 'not-found',
      detail: 'No signed-in device has that session ID.',
    },
    revoked: { kind: 'refused', reason: 'not-found', detail: 'No passkey has that ID.' },
  });
});
