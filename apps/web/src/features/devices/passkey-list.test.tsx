import { expect, mock, test } from 'bun:test';
import userEvent from '@testing-library/user-event';
import type { PromptEnd } from '../../system/passkeys/types.ts';
import { buildMockPasskey } from '../../system/test-utils/build-mock-passkey.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { PasskeyList } from './passkey-list.tsx';

test('it says how each passkey was added and used, and puts a removed one last with its end', async () => {
  const stub = buildStubNixie({
    'devices.list-passkeys': [
      buildMockPasskey({
        passkeyID: 'old',
        label: 'Old phone',
        endedAtMs: 1_800_000_000_000,
        neededFor: [],
      }),
      buildMockPasskey({ passkeyID: 'desk', label: 'Desk key' }),
      buildMockPasskey({
        passkeyID: 'phone',
        label: null,
        isSynced: true,
        allowedBy: 'passkey',
        lastUsedAtMs: 1_800_000_000_000,
      }),
    ],
  });

  const rendered = renderWithRouter(<PasskeyList />, { nixie: stub.nixie });

  await rendered.findByRole('list', { name: 'Passkeys' });

  const rows = rendered.getAllByRole('listitem').map((row) => row.textContent);

  expect(rows).toStrictEqual([
    expect.stringMatching(
      /^Desk keyOn one device · Added [^·]* with a code from the host · Never usedRemove$/u,
    ),
    expect.stringMatching(
      /^Passkey with no nameSynced between your devices · Added [^·]* with another passkey · Last used [^·]*Remove$/u,
    ),
    expect.stringMatching(/^Old phoneRemoved [^·]*$/u),
  ]);
});

test('it removes a passkey with a tap, and says that a synced one stays in your password manager', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'devices.list-passkeys': [buildMockPasskey({ label: 'Phone', isSynced: true })],
  });

  stub.updateResult('devices.revoke-passkey', {
    kind: 'needs-tap',
    level: 'fresh',
    hasPasskey: true,
  });

  const tap = mock((): Promise<PromptEnd> => {
    stub.updateValue('devices.revoke-passkey', { endedAtMs: 1_800_000_000_000 });

    stub.updateValue('devices.list-passkeys', [
      buildMockPasskey({ label: 'Phone', endedAtMs: 1_800_000_000_000 }),
    ]);

    return Promise.resolve({
      kind: 'answered',
      credentialID: 'passkey-1',
      derived: null,
      response: { id: 'passkey-1' },
    });
  });

  const nixie = {
    ...stub.nixie,
    passkeys: { ...stub.nixie.passkeys, prompts: { ...stub.nixie.passkeys.prompts, tap } },
  };

  const rendered = renderWithRouter(<PasskeyList />, { nixie });

  const remove = await rendered.findByRole('button', { name: 'Remove Phone' });

  await user.click(remove);

  const asked = rendered.getByRole('group', { name: 'Remove Phone' }).textContent;

  await user.click(rendered.getByRole('button', { name: 'Remove the passkey' }));
  await rendered.findByText('You have no passkey yet.');

  expect(asked).toContain('It stays in your password manager, so delete it there too.');

  expect(stub.askedTaps).toStrictEqual([
    {
      kind: 'act',
      operation: 'devices.revoke-passkey',
      input: { passkeyID: 'passkey-1' },
    },
  ]);
});

test('it changes nothing when you close the passkey sheet, and lets you press again', async () => {
  const user = userEvent.setup();
  const stub = buildStubNixie({ 'devices.list-passkeys': [buildMockPasskey({ label: 'Phone' })] });

  stub.updateResult('devices.revoke-passkey', {
    kind: 'needs-tap',
    level: 'fresh',
    hasPasskey: true,
  });

  const rendered = renderWithRouter(<PasskeyList />, { nixie: stub.nixie });

  const remove = await rendered.findByRole('button', { name: 'Remove Phone' });

  await user.click(remove);
  await user.click(rendered.getByRole('button', { name: 'Remove the passkey' }));

  const alert = await rendered.findByRole('alert');

  expect(alert).toHaveTextContent('You closed the passkey sheet, so nothing changed.');
  expect(rendered.getByRole('button', { name: 'Remove the passkey' })).toBeEnabled();

  await user.click(rendered.getByRole('button', { name: 'Keep it' }));

  expect(rendered.getByRole('button', { name: 'Remove Phone' })).toBeInTheDocument();
});

test('it says what needs a passkey in place of the button once nixie refuses to remove it', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie(
    { 'devices.list-passkeys': [buildMockPasskey({ label: 'Phone' })] },
    {
      'devices.revoke-passkey': {
        kind: 'refused',
        actionID: 'action-1',
        refusal: { kind: 'needed', neededFor: ['2 locked secrets'] },
        sentence:
          'Only this passkey opens 2 locked secrets, so give another passkey a copy of the key first.',
      },
    },
  );

  const rendered = renderWithRouter(<PasskeyList />, { nixie: stub.nixie });

  const remove = await rendered.findByRole('button', { name: 'Remove Phone' });

  await user.click(remove);

  stub.updateValue('devices.list-passkeys', [
    buildMockPasskey({ label: 'Phone', neededFor: ['2 locked secrets'] }),
  ]);

  await user.click(rendered.getByRole('button', { name: 'Remove the passkey' }));

  await rendered.findByText(
    'Only this passkey opens 2 locked secrets, so you can’t remove it yet.',
  );

  expect(rendered.queryByRole('button', { name: /Remove/u })).toBeNull();
});

test('it opens the dialog that adds a passkey, and lists the new one', async () => {
  const user = userEvent.setup();
  const stub = buildStubNixie({ 'devices.list-passkeys': [] });

  const request = mock(() => {
    stub.updateValue('devices.list-passkeys', [buildMockPasskey({ label: 'Phone' })]);

    return Promise.resolve('added' as const);
  });

  const nixie = { ...stub.nixie, passkeys: { ...stub.nixie.passkeys, request } };
  const rendered = renderWithRouter(<PasskeyList />, { nixie });

  await rendered.findByText('You have no passkey yet.');
  await user.click(rendered.getByRole('button', { name: 'Add a passkey' }));

  await expect(rendered.findByRole('listitem', { name: 'Phone' })).resolves.toBeInTheDocument();
});

test('it links to the page of locked secrets when the session may set up locks', async () => {
  const user = userEvent.setup();
  const stub = buildStubNixie({ 'devices.list-passkeys': [buildMockPasskey()] });

  const rendered = renderWithRouter(<PasskeyList />, {
    nixie: stub.nixie,
    modules: [{ name: 'vault', needs: ['vault.set-up-lock'] }],
  });

  const link = await rendered.findByRole('link', { name: 'Add one with a passkey you have' });

  await user.click(link);

  expect(rendered.router.state.location.pathname).toBe('/locked-secrets');
});

test('it hides that link in a nixie with no vault', async () => {
  const stub = buildStubNixie({ 'devices.list-passkeys': [buildMockPasskey()] });
  const rendered = renderWithRouter(<PasskeyList />, { nixie: stub.nixie });

  await rendered.findByRole('list', { name: 'Passkeys' });

  expect(rendered.queryByRole('link')).toBeNull();
});
