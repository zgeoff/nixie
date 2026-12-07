import { expect, test } from 'bun:test';
import { network } from '@heynixie/mock-server';
import { waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse, http } from 'msw';
import { store } from '../mocks/store';
import { vaultStore } from '../mocks/vault-store';
import { createDeviceSession } from '../test-utils/create-device-session';
import { registerStubPasskeyPrompt } from '../test-utils/register-stub-passkey-prompt';
import { render } from '../test-utils/render';
import { seedMockLock } from '../test-utils/seed-mock-lock';
import { deriveWrapKey } from './derive-wrap-key';
import { openLockCopy } from './open-lock-copy';
import { parseRecoveryCode } from './parse-recovery-code';
import { RecoveryCodeAction } from './recovery-code-action';

// A vault with a lock key pair, and 2 listed passkeys: the desk key holds a lock copy, wrapped
// under the 32 bytes of 7 that the stub prompt's first credential returns, and the phone key holds
// none.
async function setupTest() {
  await createDeviceSession();

  await store.passkeyRows.create({ credentialID: 'cred-desk', label: 'Desk key' });
  await store.passkeyRows.create({ credentialID: 'cred-phone', label: 'Phone key' });

  await seedMockLock({
    salt: 'c2FsdC1vZi10aGUtdmF1bHQ',
    holders: [
      {
        credentialID: 'cred-desk',
        prfOutput: new Uint8Array(32).fill(7).toBase64({ alphabet: 'base64url' }),
      },
    ],
    recoveryCode: new Uint8Array(32).fill(4),
  });

  return {
    user: userEvent.setup(),
    readRecoveryCopy: () => vaultStore.lockKeys.all().at(0)?.recoveryCopy ?? '',

    // whether the bytes open the recovery copy that the vault holds now
    probeOpens: async (code: Uint8Array<ArrayBuffer> | null) => {
      const lockKey = vaultStore.lockKeys.all().at(0);

      const key = await deriveWrapKey(code ?? new Uint8Array(32), lockKey?.salt ?? '', 'recovery');
      const opened = await openLockCopy(lockKey?.recoveryCopy ?? '', key, 'recovery');

      return opened !== null;
    },
  };
}

test('it shows a new recovery code that opens the recovery copy the vault now holds, after one tap, and the old code opens it no longer', async () => {
  const ctx = await setupTest();

  const prompt = registerStubPasskeyPrompt(['cred-desk']);
  const rendered = render(<RecoveryCodeAction />);
  const button = rendered.getByRole('button', { name: 'New recovery code' });

  await waitFor(() => {
    expect(button).toBeEnabled();
  });

  await ctx.user.click(button);

  const shown = await rendered.findByLabelText('Recovery code', { selector: 'output' });

  expect({
    text: shown.textContent,
    newOpens: await ctx.probeOpens(parseRecoveryCode(shown.textContent)),
    oldOpens: await ctx.probeOpens(new Uint8Array(32).fill(4)),
    taps: prompt.taps(),
  }).toStrictEqual({
    text: expect.stringMatching(/^(?:[A-Z2-7]{4} ){12}[A-Z2-7]{4}$/u),
    newOpens: true,
    oldOpens: false,
    taps: 1,
  });
});

test('it makes no recovery code, and says which passkey to tap, when the tapped passkey holds no lock copy', async () => {
  const ctx = await setupTest();

  const before = ctx.readRecoveryCopy();

  registerStubPasskeyPrompt(['cred-phone']);

  const rendered = render(<RecoveryCodeAction />);
  const button = rendered.getByRole('button', { name: 'New recovery code' });

  await waitFor(() => {
    expect(button).toBeEnabled();
  });

  await ctx.user.click(button);

  const alert = await rendered.findByRole('alert');

  expect({
    alert: alert.textContent,
    code: rendered.queryByLabelText('Recovery code'),
    isSameCopy: ctx.readRecoveryCopy() === before,
  }).toStrictEqual({
    alert:
      'The passkey you tapped holds no copy of the vault lock key, so it cannot make a recovery code. Nothing changed. Tap a passkey that holds a copy.',
    code: null,
    isSameCopy: true,
  });
});

test('it shows no recovery code and says a newer one exists when the vault refuses the replacement as stale', async () => {
  const ctx = await setupTest();

  registerStubPasskeyPrompt(['cred-desk']);

  network.use(
    http.post('https://nixie.test/rpc/vault/replaceRecoveryCode', () =>
      HttpResponse.json(
        {
          json: { defined: true, code: 'LOCK_KEY_EXISTS', status: 409, message: 'stale' },
          meta: [],
        },
        { status: 409 },
      ),
    ),
  );

  const rendered = render(<RecoveryCodeAction />);
  const button = rendered.getByRole('button', { name: 'New recovery code' });

  await waitFor(() => {
    expect(button).toBeEnabled();
  });

  await ctx.user.click(button);

  const alert = await rendered.findByRole('alert');

  expect({
    alert: alert.textContent,
    code: rendered.queryByLabelText('Recovery code'),
  }).toStrictEqual({
    alert:
      'A newer recovery code was made while this one was on its way, so this one was not saved and is not shown. Use the newer code, or make another.',
    code: null,
  });
});

test('it shows no recovery code when the vault holds another recovery copy than the one it sent', async () => {
  const ctx = await setupTest();

  registerStubPasskeyPrompt(['cred-desk']);

  // the call answers as stored, and the vault keeps the recovery copy it had
  network.use(
    http.post('https://nixie.test/rpc/vault/replaceRecoveryCode', () =>
      HttpResponse.json({ json: {}, meta: [] }),
    ),
  );

  const rendered = render(<RecoveryCodeAction />);
  const button = rendered.getByRole('button', { name: 'New recovery code' });

  await waitFor(() => {
    expect(button).toBeEnabled();
  });

  await ctx.user.click(button);

  const alert = await rendered.findByRole('alert');

  expect({
    alert: alert.textContent,
    code: rendered.queryByLabelText('Recovery code'),
  }).toStrictEqual({
    alert:
      'This page could not confirm that the vault kept the recovery code it made, so it shows you none. Make a new recovery code on the Passkeys page.',
    code: null,
  });
});

test('it shows no recovery code, and says to make a new one, when the vault stores the new recovery copy and its reply is lost', async () => {
  const ctx = await setupTest();

  const before = ctx.readRecoveryCopy();

  registerStubPasskeyPrompt(['cred-desk']);

  // the vault stores the copy, as the request it passes on shows, and the reply never arrives
  network.use(
    http.post(
      'https://nixie.test/rpc/vault/replaceRecoveryCode',
      async (info) => {
        await fetch(info.request.clone());

        return HttpResponse.error();
      },
      { once: true },
    ),
  );

  const rendered = render(<RecoveryCodeAction />);
  const button = rendered.getByRole('button', { name: 'New recovery code' });

  await waitFor(() => {
    expect(button).toBeEnabled();
  });

  await ctx.user.click(button);

  const alert = await rendered.findByRole('alert');

  expect({
    alert: alert.textContent,
    code: rendered.queryByLabelText('Recovery code'),
    isSameCopy: ctx.readRecoveryCopy() === before,
  }).toStrictEqual({
    alert:
      'This page could not confirm that the vault kept the recovery code it made, so it shows you none. Make a new recovery code on the Passkeys page.',
    code: null,
    isSameCopy: false,
  });
});

test('it says which passkey to tap when the vault answers that the tapped passkey holds no lock copy, though the challenge listed one', async () => {
  const ctx = await setupTest();

  registerStubPasskeyPrompt(['cred-desk']);

  network.use(
    http.post('https://nixie.test/rpc/vault/replaceRecoveryCode', () =>
      HttpResponse.json(
        {
          json: {
            defined: true,
            code: 'NO_COPY',
            status: 403,
            message: 'This passkey holds no copy',
          },
          meta: [],
        },
        { status: 403 },
      ),
    ),
  );

  const rendered = render(<RecoveryCodeAction />);
  const button = rendered.getByRole('button', { name: 'New recovery code' });

  await waitFor(() => {
    expect(button).toBeEnabled();
  });

  await ctx.user.click(button);

  const alert = await rendered.findByRole('alert');

  expect({
    alert: alert.textContent,
    code: rendered.queryByLabelText('Recovery code'),
  }).toStrictEqual({
    alert:
      'The passkey you tapped holds no copy of the vault lock key, so it cannot make a recovery code. Nothing changed. Tap a passkey that holds a copy.',
    code: null,
  });
});
