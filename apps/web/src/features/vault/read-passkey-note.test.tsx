import { expect, test } from 'bun:test';
import { act, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import invariant from 'tiny-invariant';
import { createPasskeyDesk } from '../../system/passkeys/create-passkey-desk.ts';
import { PasskeyGate } from '../../system/passkeys/passkey-gate.tsx';
import type { PromptEnd } from '../../system/passkeys/types.ts';
import { buildMockPasskey } from '../../system/test-utils/build-mock-passkey.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { createLockKeyPair } from './cipher/create-lock-key-pair.ts';
import { createLockCopy } from './create-lock-copy.ts';
import { vaultModule } from './vault-module.ts';

// A page with the vault's module, whose browser makes a passkey at the first press.
function setupTest() {
  const stub = buildStubNixie({});
  const desk = createPasskeyDesk();

  // what the sheet of each tap ends with, in order
  const taps: PromptEnd[] = [];

  const nixie = {
    ...stub.nixie,
    passkeys: {
      prompts: {
        tap: () => Promise.resolve(taps.shift() ?? ({ kind: 'cancelled' } as const)),
        makePasskey: () =>
          Promise.resolve({
            kind: 'answered',
            response: { id: 'fern' },
            credentialID: 'fern',
            derived: null,
          } as const),
      },
      request: desk.request,
    },
  };

  return {
    stub,
    taps,
    desk,
    show: () =>
      render(<PasskeyGate desk={desk} isNewlySignedIn={false} />, {
        nixie,
        modules: [vaultModule],
      }),
  };
}

test('it lets a passkey added with a host code open your locked secrets, in the same dialog', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();
  const salt = 'c2FsdC1vZi10aGUtdmF1bHQ';

  const pair = await createLockKeyPair();

  const copy = await createLockCopy(pair.privateKey, {
    material: new Uint8Array(32).fill(7),
    salt,
    credentialID: 'cred-desk',
    publicKey: pair.publicKey,
  });

  invariant(copy !== null);

  const copies = [{ passkeyID: 'passkey-desk', copy }];

  ctx.stub.updateAddedPasskey({ kind: 'added', passkeyID: 'passkey-fern', ended: [] });
  ctx.stub.updateValue('vault.add-lock-copy', { passkeyID: 'passkey-fern' });

  ctx.stub.updateValue('devices.list-passkeys', [
    buildMockPasskey({ passkeyID: 'passkey-desk', label: 'Desk key' }),
    buildMockPasskey({ passkeyID: 'passkey-fern', label: 'Fern phone' }),
  ]);

  ctx.stub.updateValue('vault.read-lock', {
    isSetUp: true,
    locked: 1,
    lock: {
      salt,
      publicKey: pair.publicKey,
      publicKeyDigest: 'digest-1',
      copies,
      recoveryCopy: 'cmVjb3Zlcnk',
      recoveryVersion: 1,
      locked: 1,
    },
  });

  ctx.stub.updateAskedTap({
    kind: 'asked',
    options: {
      challenge: 'challenge-1',
      rpId: 'nixie.example',
      timeout: 300_000,
      allowCredentials: [
        { id: 'cred-desk', type: 'public-key' },
        { id: 'cred-fern', type: 'public-key' },
      ],
      userVerification: 'required',
    },
    passkeys: [
      { credentialID: 'cred-desk', passkeyID: 'passkey-desk' },
      { credentialID: 'cred-fern', passkeyID: 'passkey-fern' },
    ],
    tapKey: { salt, copies },
  });

  ctx.taps.push(
    {
      kind: 'answered',
      response: { id: 'cred-desk' },
      credentialID: 'cred-desk',
      derived: new Uint8Array(32).fill(7),
    },
    {
      kind: 'answered',
      response: { id: 'cred-fern' },
      credentialID: 'cred-fern',
      derived: new Uint8Array(32).fill(8),
    },
  );

  const rendered = ctx.show();

  const answer = await act(() => Promise.resolve({ waiting: ctx.desk.request() }));
  const add = await rendered.findByRole('button', { name: 'Add a passkey' });

  await user.click(add);

  const next = await rendered.findByRole('dialog', { name: 'Passkey added' });

  expect(next).toHaveTextContent('Fern phone opens no locked secret yet.');
  expect(rendered.getByLabelText('Recovery code')).toBeVisible();

  await user.click(rendered.getByRole('button', { name: 'Use a passkey that does' }));
  await rendered.findByText('Fern phone opens your locked secrets now.');

  expect(ctx.stub.calls.filter((call) => call.clientActionID !== undefined)).toStrictEqual([
    {
      operation: 'vault.add-lock-copy',
      input: {
        publicKeyDigest: 'digest-1',
        passkeyID: 'passkey-fern',
        copy: expect.any(String),
      },
      clientActionID: expect.any(String),
      tap: { evidence: { id: 'cred-fern' } },
    },
  ]);

  const done = await rendered.findByRole('button', { name: 'Done' });

  expect(done).toHaveFocus();
  expect(rendered.queryByRole('button', { name: 'Later' })).toBeNull();

  await user.click(done);

  await expect(answer.waiting).resolves.toBe('added');
});

test('it closes with no next step when the new passkey opens your locked secrets already', async () => {
  const ctx = setupTest();

  ctx.stub.updateAddedPasskey({ kind: 'added', passkeyID: 'passkey-fern', ended: [] });
  ctx.stub.updateValue('devices.list-passkeys', [buildMockPasskey({ passkeyID: 'passkey-fern' })]);

  ctx.stub.updateValue('vault.read-lock', {
    isSetUp: true,
    locked: 1,
    lock: {
      salt: 'c2FsdC1vZi10aGUtdmF1bHQ',
      publicKey: 'cHVibGlj',
      publicKeyDigest: 'digest-1',
      copies: [{ passkeyID: 'passkey-fern', copy: 'Y29weQ' }],
      recoveryCopy: 'cmVjb3Zlcnk',
      recoveryVersion: 1,
      locked: 1,
    },
  });

  const rendered = ctx.show();

  const answer = await act(() => Promise.resolve({ waiting: ctx.desk.request() }));
  const add = await rendered.findByRole('button', { name: 'Add a passkey' });

  await userEvent.click(add);

  await expect(answer.waiting).resolves.toBe('added');
});

test('it closes with no note after a host code added a passkey, when you have no locks', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('devices.list-passkeys', [buildMockPasskey()]);
  ctx.stub.updateValue('vault.read-lock', { lock: null, isSetUp: false, locked: 0 });

  const rendered = ctx.show();

  const answer = await act(() => Promise.resolve({ waiting: ctx.desk.request() }));
  const add = await rendered.findByRole('button', { name: 'Add a passkey' });

  await userEvent.click(add);

  await expect(answer.waiting).resolves.toBe('added');

  await waitFor(() => {
    expect(rendered.queryByRole('dialog')).toBeNull();
  });
});

test('it offers access to the passkey that this tab added, when another tab added one after it', async () => {
  const ctx = setupTest();

  ctx.stub.updateAddedPasskey({ kind: 'added', passkeyID: 'passkey-fern', ended: [] });

  ctx.stub.updateValue('devices.list-passkeys', [
    buildMockPasskey({ passkeyID: 'passkey-desk', label: 'Desk key' }),
    buildMockPasskey({ passkeyID: 'passkey-fern', label: 'Fern phone' }),
    buildMockPasskey({ passkeyID: 'passkey-moss', label: 'Moss tablet' }),
  ]);

  ctx.stub.updateValue('vault.read-lock', {
    isSetUp: true,
    locked: 1,
    lock: {
      salt: 'c2FsdC1vZi10aGUtdmF1bHQ',
      publicKey: 'cHVibGlj',
      publicKeyDigest: 'digest-1',
      copies: [{ passkeyID: 'passkey-desk', copy: 'Y29weQ' }],
      recoveryCopy: 'cmVjb3Zlcnk',
      recoveryVersion: 1,
      locked: 1,
    },
  });

  const rendered = ctx.show();

  act(() => {
    void ctx.desk.request();
  });

  const add = await rendered.findByRole('button', { name: 'Add a passkey' });

  await userEvent.click(add);

  const next = await rendered.findByRole('dialog', { name: 'Passkey added' });

  expect(next).toHaveTextContent('Fern phone opens no locked secret yet.');
});

test('it offers no access when the passkey that this tab added has ended', async () => {
  const ctx = setupTest();

  ctx.stub.updateAddedPasskey({ kind: 'added', passkeyID: 'passkey-fern', ended: [] });

  ctx.stub.updateValue('devices.list-passkeys', [
    buildMockPasskey({ passkeyID: 'passkey-fern', endedAtMs: 1_800_000_000_000 }),
    buildMockPasskey({ passkeyID: 'passkey-moss', label: 'Moss tablet' }),
  ]);

  ctx.stub.updateValue('vault.read-lock', {
    isSetUp: true,
    locked: 1,
    lock: {
      salt: 'c2FsdC1vZi10aGUtdmF1bHQ',
      publicKey: 'cHVibGlj',
      publicKeyDigest: 'digest-1',
      copies: [{ passkeyID: 'passkey-desk', copy: 'Y29weQ' }],
      recoveryCopy: 'cmVjb3Zlcnk',
      recoveryVersion: 1,
      locked: 1,
    },
  });

  const rendered = ctx.show();

  const answer = await act(() => Promise.resolve({ waiting: ctx.desk.request() }));
  const add = await rendered.findByRole('button', { name: 'Add a passkey' });

  await userEvent.click(add);

  await waitFor(() => {
    expect(rendered.queryByRole('dialog')).toBeNull();
  });

  await expect(answer.waiting).resolves.toBe('added');
});
