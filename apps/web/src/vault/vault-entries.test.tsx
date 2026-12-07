import { expect, onTestFinished, test } from 'bun:test';
import { network } from '@heynixie/mock-server';
import { onlineManager } from '@tanstack/react-query';
import { waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse, http } from 'msw';
import { store } from '../mocks/store';
import { vaultStore } from '../mocks/vault-store';
import { createDeviceSession } from '../test-utils/create-device-session';
import { registerStubPasskeyPrompt } from '../test-utils/register-stub-passkey-prompt';
import { renderRoute } from '../test-utils/render-route';
import { seedMockLock } from '../test-utils/seed-mock-lock';

// An entry sealed to the lock public key, and 2 listed passkeys: the desk key holds a lock copy and
// the phone key holds none. The stub prompt's first credential returns 32 bytes of 7 as its PRF
// output and its second 32 bytes of 8, so the desk key's copy is wrapped under the bytes it returns.
async function setupTest() {
  await createDeviceSession();

  await vaultStore.groups.create({ shortID: 'g-default', name: 'default', isDefault: true });

  await vaultStore.entries.create({
    account: 'acct-1',
    label: 'Allotment forum',
    group: 'default',
    origins: ['https://allotment.example.org'],
    password: 'pw-not-real-21',
  });

  await store.passkeyRows.create({ credentialID: 'cred-desk', label: 'Desk key' });
  await store.passkeyRows.create({ credentialID: 'cred-phone', label: 'Phone key' });

  return {
    user: userEvent.setup(),
    recoveryCode: 'BMYF K6U7 YTUQ 4M2Y PWRM P3AR GZNY BJOK 54KD SXUD VDG7 EFZ4 MGDA',

    // wraps the desk key's copy under 32 bytes of the value: 7 when the stub prompt lists the desk
    // key first, and 8 when it lists the desk key second
    lockForDesk: async (prfByte: number) => {
      const seeded = await seedMockLock({
        salt: 'c2FsdC1vZi10aGUtdmF1bHQ',
        holders: [
          {
            credentialID: 'cred-desk',
            prfOutput: new Uint8Array(32).fill(prfByte).toBase64({ alphabet: 'base64url' }),
          },
        ],
        recoveryCode: Uint8Array.fromBase64('CzBVep_E6Q4zWH2ix-wRNluApcrvFDleg6jN8hc8YYY', {
          alphabet: 'base64url',
        }),
      });

      await seeded.sealEntry('acct-1');
    },
    readEntry: () => vaultStore.entries.all().at(0),
    readCopies: () =>
      vaultStore.lockCopies
        .all()
        .map((copy) => ({ credentialID: copy.credentialID, wrapped: copy.wrapped })),
    readCopyHolders: () =>
      vaultStore.lockCopies
        .all()
        .map((copy) => copy.credentialID)
        .toSorted(),

    // the calls on the vault that carried a passkey, which the mock records
    readVaultCalls: () =>
      store.passkeyChecks.all().filter((check) => check.challenge === 'locked_answer').length,
  };
}

test('it reveals a sealed entry after one tap from a passkey that holds a lock copy', async () => {
  const ctx = await setupTest();

  await ctx.lockForDesk(7);

  const prompt = registerStubPasskeyPrompt(['cred-desk']);
  const rendered = renderRoute('/vault');

  const reveal = await rendered.findByRole('button', { name: 'Reveal password' });

  await waitFor(() => {
    expect(reveal).toBeEnabled();
  });

  await ctx.user.click(reveal);

  const shown = await rendered.findByLabelText('Password', { selector: 'output' });

  expect({ shown: shown.textContent, taps: prompt.taps() }).toStrictEqual({
    shown: 'pw-not-real-21',
    taps: 1,
  });
});

test('it unlocks a sealed entry after one tap from a passkey that holds a lock copy', async () => {
  const ctx = await setupTest();

  await ctx.lockForDesk(7);

  registerStubPasskeyPrompt(['cred-desk']);

  const rendered = renderRoute('/vault');

  const unlock = await rendered.findByRole('button', { name: 'Unlock' });

  await waitFor(() => {
    expect(unlock).toBeEnabled();
  });

  await ctx.user.click(unlock);
  await rendered.findByRole('button', { name: 'Lock' });

  expect(ctx.readEntry()?.isLocked).toBe(false);
});

test('it changes the password of a sealed entry after one tap from a passkey that holds a lock copy', async () => {
  const ctx = await setupTest();

  await ctx.lockForDesk(7);

  registerStubPasskeyPrompt(['cred-desk']);

  const rendered = renderRoute('/vault');

  const form = await rendered.findByRole('form', { name: 'Change Allotment forum' });

  const save = within(form).getByRole('button', { name: 'Save changes' });

  await waitFor(() => {
    expect(save).toBeEnabled();
  });

  await ctx.user.type(within(form).getByLabelText('New password'), 'pw-not-real-22');
  await ctx.user.click(save);

  await waitFor(() => {
    expect(ctx.readEntry()?.password).toBe('pw-not-real-22');
  });

  expect(ctx.readEntry()?.isLocked).toBe(true);
});

test('it names the passkeys that hold a copy and sends no reveal when the tapped passkey holds none', async () => {
  const ctx = await setupTest();

  await ctx.lockForDesk(8);

  registerStubPasskeyPrompt(['cred-phone']);

  const rendered = renderRoute('/vault');

  const reveal = await rendered.findByRole('button', { name: 'Reveal password' });

  await waitFor(() => {
    expect(reveal).toBeEnabled();
  });

  await ctx.user.click(reveal);

  const alert = await rendered.findByRole('alert');

  await waitFor(() => {
    expect(alert.textContent).toInclude('Desk key');
  });

  expect({
    alert: alert.textContent,
    vaultCalls: ctx.readVaultCalls(),
    leaks: document.body.innerHTML.includes('pw-not-real-21'),
  }).toStrictEqual({
    alert:
      'The passkey you tapped holds no copy of the vault lock key, so it cannot open a locked entry. Nothing changed. Try again with a passkey that holds a copy: Desk key.',
    vaultCalls: 0,
    leaks: false,
  });
});

test('it sets the tapped passkey up after a tap from a passkey that holds a copy, and then reveals with it', async () => {
  const ctx = await setupTest();

  await ctx.lockForDesk(8);

  // the reveal that fails, the desk key that opens the lock key, the phone key twice
  const prompt = registerStubPasskeyPrompt(['cred-phone', 'cred-desk', 'cred-phone']);
  const rendered = renderRoute('/vault');

  const reveal = await rendered.findByRole('button', { name: 'Reveal password' });

  await waitFor(() => {
    expect(reveal).toBeEnabled();
  });

  await ctx.user.click(reveal);

  const setUp = await rendered.findByRole('button', { name: 'Set up with 2 taps' });

  await ctx.user.click(setUp);
  await rendered.findByRole('status');
  await ctx.user.click(reveal);

  const shown = await rendered.findByLabelText('Password', { selector: 'output' });

  expect({
    shown: shown.textContent,
    taps: prompt.taps(),
    holders: ctx.readCopyHolders(),
  }).toStrictEqual({ shown: 'pw-not-real-21', taps: 4, holders: ['cred-desk', 'cred-phone'] });
});

test('it sets the tapped passkey up with the recovery code, and then reveals with it', async () => {
  const ctx = await setupTest();

  await ctx.lockForDesk(8);

  const prompt = registerStubPasskeyPrompt(['cred-phone']);
  const rendered = renderRoute('/vault');

  const reveal = await rendered.findByRole('button', { name: 'Reveal password' });

  await waitFor(() => {
    expect(reveal).toBeEnabled();
  });

  await ctx.user.click(reveal);

  const codeInput = await rendered.findByLabelText('Recovery code');

  await ctx.user.type(codeInput, ctx.recoveryCode);
  await ctx.user.click(rendered.getByRole('button', { name: 'Set up with the recovery code' }));
  await rendered.findByRole('status');
  await ctx.user.click(reveal);

  const shown = await rendered.findByLabelText('Password', { selector: 'output' });

  expect({
    shown: shown.textContent,
    taps: prompt.taps(),
    holders: ctx.readCopyHolders(),
  }).toStrictEqual({ shown: 'pw-not-real-21', taps: 3, holders: ['cred-desk', 'cred-phone'] });
});

test('it asks for no tap and says so when the typed recovery code is no code', async () => {
  const ctx = await setupTest();

  await ctx.lockForDesk(8);

  const prompt = registerStubPasskeyPrompt(['cred-phone']);
  const rendered = renderRoute('/vault');

  const reveal = await rendered.findByRole('button', { name: 'Reveal password' });

  await waitFor(() => {
    expect(reveal).toBeEnabled();
  });

  await ctx.user.click(reveal);

  const input = await rendered.findByLabelText('Recovery code');

  await ctx.user.type(input, 'not a code');
  await ctx.user.click(rendered.getByRole('button', { name: 'Set up with the recovery code' }));

  const alert = await rendered.findByText(/That recovery code did not open/u);

  expect({
    alert: alert.textContent,
    taps: prompt.taps(),
    typed: input instanceof HTMLInputElement ? input.value : 'no input',
    holders: ctx.readCopyHolders(),
  }).toStrictEqual({
    alert:
      'That recovery code did not open the vault lock key. Check each letter and digit, and try again.',
    taps: 1,
    typed: '',
    holders: ['cred-desk'],
  });
});

test('it stops a setup whose last tap came from another passkey than the one that could not open the entry, and leaves each copy as it was', async () => {
  const ctx = await setupTest();

  await ctx.lockForDesk(8);

  const prompt = registerStubPasskeyPrompt(['cred-phone', 'cred-desk', 'cred-desk']);
  const rendered = renderRoute('/vault');

  const reveal = await rendered.findByRole('button', { name: 'Reveal password' });

  await waitFor(() => {
    expect(reveal).toBeEnabled();
  });

  await ctx.user.click(reveal);

  const copiesBefore = ctx.readCopies();

  const setUp = await rendered.findByRole('button', { name: 'Set up with 2 taps' });

  await ctx.user.click(setUp);

  const alert = await rendered.findByText(/The last tap came from a different passkey/u);

  expect({
    alert: alert.textContent,
    copies: ctx.readCopies(),
    allowedCounts: prompt.allowedCounts(),
  }).toStrictEqual({
    alert:
      'The last tap came from a different passkey than the one you are setting up, so nothing was saved. Start again, and finish with the passkey that could not open the entry.',
    copies: copiesBefore,
    allowedCounts: [0, 0, 1],
  });
});

test('it stops a setup whose first tap came from the passkey to set up, before a second tap', async () => {
  const ctx = await setupTest();

  await ctx.lockForDesk(8);

  const prompt = registerStubPasskeyPrompt(['cred-phone']);
  const rendered = renderRoute('/vault');

  const reveal = await rendered.findByRole('button', { name: 'Reveal password' });

  await waitFor(() => {
    expect(reveal).toBeEnabled();
  });

  await ctx.user.click(reveal);

  const setUp = await rendered.findByRole('button', { name: 'Set up with 2 taps' });

  await ctx.user.click(setUp);

  const alert = await rendered.findByText(
    /The first tap came from the passkey you are setting up/u,
  );

  expect({
    alert: alert.textContent,
    taps: prompt.taps(),
    holders: ctx.readCopyHolders(),
  }).toStrictEqual({
    alert:
      'The first tap came from the passkey you are setting up. Start again: tap a passkey that holds a copy first, then the passkey to set up.',
    taps: 2,
    holders: ['cred-desk'],
  });
});

test('it says the list of passkeys did not load, and still offers the setup, when the list fails', async () => {
  const ctx = await setupTest();

  await ctx.lockForDesk(8);

  registerStubPasskeyPrompt(['cred-phone']);

  network.use(
    http.post('https://nixie.test/rpc/passkeys/list', () =>
      HttpResponse.json(
        {
          json: {
            defined: false,
            code: 'INTERNAL_SERVER_ERROR',
            status: 500,
            message: 'The host failed',
          },
          meta: [],
        },
        { status: 500 },
      ),
    ),
  );

  const rendered = renderRoute('/vault');

  const reveal = await rendered.findByRole('button', { name: 'Reveal password' });

  await waitFor(() => {
    expect(reveal).toBeEnabled();
  });

  await ctx.user.click(reveal);

  const alert = await rendered.findByText(/The list of your passkeys did not load/u);

  expect({
    alert: alert.textContent,
    isSetupOffered: !rendered
      .getByRole('button', { name: 'Set up with 2 taps' })
      .hasAttribute('disabled'),
  }).toStrictEqual({
    alert:
      'The passkey you tapped holds no copy of the vault lock key, so it cannot open a locked entry. Nothing changed. The list of your passkeys did not load, so this page cannot say which ones hold a copy. Reload to see them.',
    isSetupOffered: true,
  });
});

test('it empties the recovery code field as it is submitted and sets the passkey up, with the browser offline', async () => {
  const ctx = await setupTest();

  await ctx.lockForDesk(8);

  registerStubPasskeyPrompt(['cred-phone']);

  const rendered = renderRoute('/vault');

  const reveal = await rendered.findByRole('button', { name: 'Reveal password' });

  await waitFor(() => {
    expect(reveal).toBeEnabled();
  });

  await ctx.user.click(reveal);

  const input = await rendered.findByLabelText('Recovery code');

  await ctx.user.type(input, ctx.recoveryCode);

  onlineManager.setOnline(false);

  onTestFinished(() => {
    onlineManager.setOnline(true);
  });

  await ctx.user.click(rendered.getByRole('button', { name: 'Set up with the recovery code' }));

  const typedAfterSubmit = input instanceof HTMLInputElement ? input.value : 'no input';

  await rendered.findByRole('status');

  expect({ typedAfterSubmit, holders: ctx.readCopyHolders() }).toStrictEqual({
    typedAfterSubmit: '',
    holders: ['cred-desk', 'cred-phone'],
  });
});
