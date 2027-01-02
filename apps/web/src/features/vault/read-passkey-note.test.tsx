import { expect, test } from 'bun:test';
import { act, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createPasskeyDesk } from '../../system/passkeys/create-passkey-desk.ts';
import { PasskeyGate } from '../../system/passkeys/passkey-gate.tsx';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { vaultModule } from './vault-module.ts';

// A page with the vault's module, whose browser makes a passkey at the first press.
function setupTest() {
  const stub = buildStubNixie({});
  const desk = createPasskeyDesk();

  const nixie = {
    ...stub.nixie,
    passkeys: {
      prompts: {
        ...stub.nixie.passkeys.prompts,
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
    desk,
    show: () =>
      render(<PasskeyGate desk={desk} isNewlySignedIn={false} />, {
        nixie,
        modules: [vaultModule],
      }),
  };
}

test('it says that a passkey added with a host code opens no locked secret, while you have locks', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('vault.read-lock', {
    isSetUp: true,
    locked: 1,
    lock: {
      salt: 'c2FsdC1vZi10aGUtdmF1bHQ',
      publicKey: 'cHVibGlj',
      publicKeyDigest: 'digest-1',
      copies: [],
      recoveryCopy: 'cmVjb3Zlcnk',
      recoveryVersion: 1,
      locked: 1,
    },
  });

  const rendered = ctx.show();

  const answer = await act(() => Promise.resolve({ waiting: ctx.desk.request() }));
  const add = await rendered.findByRole('button', { name: 'Add a passkey' });

  await userEvent.click(add);

  const note = await rendered.findByRole('dialog', { name: 'Passkey added' });

  expect(note).toHaveTextContent(
    'Use your recovery code in Vault to open locked secrets with this passkey.',
  );

  expect(rendered.getByRole('link', { name: 'Open Vault' })).toHaveAttribute(
    'href',
    '/vault#locked-secrets-heading',
  );

  await userEvent.click(rendered.getByRole('button', { name: 'Later' }));

  await expect(answer.waiting).resolves.toBe('added');
});

test('it closes with no note after a host code added a passkey, when you have no locks', async () => {
  const ctx = setupTest();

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
