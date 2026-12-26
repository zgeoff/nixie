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
    expect.stringMatching(
      /^Old phoneOn one device · Added [^·]* with a code from the host · Never usedRemoved [^·]*$/u,
    ),
  ]);
});

test('it removes a passkey with a tap, and says that a synced one stays in your password manager', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'devices.list-passkeys': [buildMockPasskey({ label: 'Phone', isSynced: true })],
  });

  stub.updateResult('devices.revoke-passkey', {
    kind: 'needs-tap',
    level: 'every-time',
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
    level: 'every-time',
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

  // the list isn't read again while the test looks
  stub.hold('devices.list-passkeys');

  await user.click(rendered.getByRole('button', { name: 'Remove the passkey' }));

  await rendered.findByText(
    'Only this passkey opens 2 locked secrets, so you can’t remove it yet.',
  );

  expect(rendered.queryByRole('button', { name: /Remove/u })).toBeNull();
});

test('it offers a refused removal again once a later read says nothing needs the passkey', async () => {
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

  const gate = stub.hold('devices.list-passkeys');

  await user.click(rendered.getByRole('button', { name: 'Remove the passkey' }));

  await rendered.findByText(
    'Only this passkey opens 2 locked secrets, so you can’t remove it yet.',
  );

  gate.resolve();

  await expect(rendered.findByRole('button', { name: 'Remove Phone' })).resolves.toBeEnabled();
});

test('it shows the form that adds a passkey only once the list is there, so its button stays put', async () => {
  const stub = buildStubNixie({ 'devices.list-passkeys': [buildMockPasskey({ label: 'Phone' })] });
  const gate = stub.hold('devices.list-passkeys');
  const rendered = renderWithRouter(<PasskeyList />, { nixie: stub.nixie });

  await rendered.findByText('Loading the passkeys…');

  const before = rendered.queryByRole('form', { name: 'Add a passkey' });

  gate.resolve();

  await rendered.findByRole('listitem', { name: 'Phone' });

  expect(before).toBeNull();
  expect(rendered.getByRole('button', { name: 'Add with a passkey' })).toBeEnabled();
});

test('it counts no removed passkey as one that can allow another', async () => {
  const stub = buildStubNixie({
    'devices.list-passkeys': [buildMockPasskey({ endedAtMs: 1_800_000_000_000 })],
  });

  const rendered = renderWithRouter(<PasskeyList />, { nixie: stub.nixie });

  await expect(
    rendered.findByRole('button', { name: 'Add with a passkey' }),
  ).resolves.toBeDisabled();
});

test('it says that the passkeys did not load, and never that you have none, then loads them again', async () => {
  const user = userEvent.setup();
  const stub = buildStubNixie({});
  const rendered = renderWithRouter(<PasskeyList />, { nixie: stub.nixie });

  const again = await rendered.findByRole('button', { name: 'Load them again' });

  const alert = rendered.getByRole('alert').textContent;
  const empties = rendered.queryAllByText('You have no passkey yet.').length;

  stub.updateValue('devices.list-passkeys', [buildMockPasskey({ label: 'Phone' })]);

  await user.click(again);
  await rendered.findByRole('button', { name: 'Remove Phone' });

  expect({ alert, empties, alertsAfter: rendered.queryAllByRole('alert').length }).toStrictEqual({
    alert: expect.toStartWith('The passkeys did not load.'),
    empties: 0,
    alertsAfter: 0,
  });
});
