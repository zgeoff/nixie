import { expect, mock, test } from 'bun:test';
import userEvent from '@testing-library/user-event';
import { createPasskeyDesk } from '../../system/passkeys/create-passkey-desk.ts';
import { PasskeyGate } from '../../system/passkeys/passkey-gate.tsx';
import type { PromptEnd } from '../../system/passkeys/types.ts';
import { buildMockPasskey } from '../../system/test-utils/build-mock-passkey.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { PasskeyList } from './passkey-list.tsx';

test('it says how each passkey was added and used, and puts a removed one last with its end', async () => {
  const user = userEvent.setup();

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
  await user.click(rendered.getByText('Removed passkeys'));

  const rows = rendered.getAllByRole('listitem').map((row) => row.textContent);

  expect(rows).toStrictEqual([
    expect.stringMatching(
      /^Desk keyOn one device · Never usedAdded .+ with a code from the hostRemove$/u,
    ),
    expect.stringMatching(
      /^Passkey with no nameSynced · Last used .+Added .+ with another passkeyRemove$/u,
    ),
    expect.stringMatching(
      /^Old phoneOn one device · Never usedAdded .+ with a code from the hostRemoved .+$/u,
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

  const asked = rendered.getByRole('dialog', { name: 'Remove Phone?' }).textContent;

  await user.click(rendered.getByRole('button', { name: 'Remove the passkey' }));
  await rendered.findByText('You have no active passkeys.');

  expect(asked).toContain('The passkey stays in your password manager.');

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

test('it waits for the list before offering the add dialog, then restores focus on Escape', async () => {
  const user = userEvent.setup();
  const stub = buildStubNixie({ 'devices.list-passkeys': [buildMockPasskey({ label: 'Phone' })] });
  const gate = stub.hold('devices.list-passkeys');
  const desk = createPasskeyDesk();
  const nixie = { ...stub.nixie, passkeys: { ...stub.nixie.passkeys, request: desk.request } };

  const rendered = renderWithRouter(
    <>
      <PasskeyList />
      <PasskeyGate desk={desk} isNewlySignedIn={false} />
    </>,
    { nixie },
  );

  await rendered.findByText('Loading the passkeys…');

  const before = rendered.queryByRole('button', { name: 'Add a passkey' });

  gate.resolve();

  await rendered.findByRole('listitem', { name: 'Phone' });

  expect(before).toBeNull();
  expect(rendered.queryByRole('form')).toBeNull();

  const add = rendered.getByRole('button', { name: 'Add a passkey' });

  await user.click(add);
  await rendered.findByRole('dialog', { name: 'Add a passkey' });

  expect(rendered.getByRole('button', { name: 'Add with a passkey' })).toBeEnabled();

  await user.keyboard('{Escape}');

  expect(add).toHaveFocus();
  expect(rendered.queryByRole('dialog')).toBeNull();
});

test('it adds a passkey that one you have allows, with no access to anything locked, and says so', async () => {
  const user = userEvent.setup();
  const stub = buildStubNixie({ 'devices.list-passkeys': [buildMockPasskey({ label: 'Phone' })] });
  const desk = createPasskeyDesk();

  const prompts = {
    tap: () =>
      Promise.resolve({
        kind: 'answered' as const,
        credentialID: 'cred-old',
        derived: null,
        response: { id: 'cred-old' },
      }),
    makePasskey: () =>
      Promise.resolve({
        kind: 'answered' as const,
        credentialID: 'cred-new',
        derived: null,
        response: { id: 'cred-new' },
      }),
  };

  const nixie = { ...stub.nixie, passkeys: { prompts, request: desk.request } };

  const rendered = renderWithRouter(
    <>
      <PasskeyList />
      <PasskeyGate desk={desk} isNewlySignedIn={false} />
    </>,
    { nixie },
  );

  const add = await rendered.findByRole('button', { name: 'Add a passkey' });

  await user.click(add);

  const allow = await rendered.findByRole('button', { name: 'Add with a passkey' });

  await user.click(allow);
  await rendered.findByText('The passkey was added.');

  expect({ askedTaps: stub.askedTaps, ...stub.passkeyAdds }).toStrictEqual({
    askedTaps: [{ kind: 'add-passkey' }],
    begun: [{ by: { kind: 'tap', evidence: { id: 'cred-old' } }, endsOthers: false }],
    finished: [{ clientActionID: expect.any(String), response: { id: 'cred-new' }, label: null }],
  });
});

test('it counts no removed passkey as one that can allow another', async () => {
  const stub = buildStubNixie({
    'devices.list-passkeys': [buildMockPasskey({ endedAtMs: 1_800_000_000_000 })],
  });

  const desk = createPasskeyDesk();
  const nixie = { ...stub.nixie, passkeys: { ...stub.nixie.passkeys, request: desk.request } };

  const rendered = renderWithRouter(
    <>
      <PasskeyList />
      <PasskeyGate desk={desk} isNewlySignedIn={false} />
    </>,
    { nixie },
  );

  const user = userEvent.setup();

  const add = await rendered.findByRole('button', { name: 'Add a passkey' });

  await user.click(add);
  await rendered.findByRole('dialog', { name: 'Add a passkey' });

  expect(rendered.queryByRole('button', { name: 'Add with a passkey' })).toBeNull();
  expect(stub.askedTaps).toStrictEqual([]);
});

test('it says that the passkeys did not load, and never that you have none, then loads them again', async () => {
  const user = userEvent.setup();
  const stub = buildStubNixie({});
  const rendered = renderWithRouter(<PasskeyList />, { nixie: stub.nixie });

  const again = await rendered.findByRole('button', { name: 'Try again' });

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

test('it warns before removing the last passkey and returns focus on Escape', async () => {
  const user = userEvent.setup();
  const stub = buildStubNixie({ 'devices.list-passkeys': [buildMockPasskey({ label: 'Phone' })] });
  const rendered = renderWithRouter(<PasskeyList />, { nixie: stub.nixie });

  const trigger = await rendered.findByRole('button', { name: 'Remove Phone' });

  await user.click(trigger);

  const question = rendered.getByRole('dialog', { name: 'Remove Phone?' }).textContent;

  await user.keyboard('{Escape}');

  expect(question).toInclude('last passkey');
  expect(rendered.getByRole('button', { name: 'Remove Phone' })).toHaveFocus();
  expect(stub.askedTaps).toStrictEqual([]);
});

test('it stops offering to remove a passkey after confirmation even if the list cannot refresh', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'devices.list-passkeys': [buildMockPasskey({ label: 'Desk' })],
    'devices.revoke-passkey': { endedAtMs: 1_800_000_000_000 },
  });

  const rendered = renderWithRouter(<PasskeyList />, { nixie: stub.nixie });

  const trigger = await rendered.findByRole('button', { name: 'Remove Desk' });

  await user.click(trigger);

  stub.updateResult('devices.list-passkeys', {
    kind: 'failed',
    actionID: 'request-1',
    reason: 'busy',
  });

  await user.click(rendered.getByRole('button', { name: 'Remove the passkey' }));
  await rendered.findByRole('alert');

  expect(rendered.queryByRole('button', { name: 'Remove Desk' })).toBeNull();
  expect(rendered.getByText('Removed passkeys')).toBeInTheDocument();
});

test.each(['{Escape}', '{Enter}'])(
  'it keeps the passkey with %s while waiting for a press to open the sheet',
  async (key) => {
    const user = userEvent.setup();
    const stub = buildStubNixie({ 'devices.list-passkeys': [buildMockPasskey({ label: 'Desk' })] });

    stub.updateResult('devices.revoke-passkey', {
      kind: 'needs-tap',
      level: 'every-time',
      hasPasskey: true,
    });

    const tap = mock((): Promise<PromptEnd> => Promise.resolve({ kind: 'needs-press' }));

    const nixie = {
      ...stub.nixie,
      passkeys: { ...stub.nixie.passkeys, prompts: { ...stub.nixie.passkeys.prompts, tap } },
    };

    const rendered = renderWithRouter(<PasskeyList />, { nixie });

    const trigger = await rendered.findByRole('button', { name: 'Remove Desk' });

    await user.click(trigger);
    await user.click(rendered.getByRole('button', { name: 'Remove the passkey' }));
    await rendered.findByRole('button', { name: 'Use your passkey' });

    expect(rendered.getByRole('button', { name: 'Keep it' })).toHaveFocus();

    await user.keyboard(key);

    expect(rendered.getByRole('button', { name: 'Remove Desk' })).toHaveFocus();
    expect(rendered.queryByRole('button', { name: 'Use your passkey' })).toBeNull();
    expect(tap).toHaveBeenCalledOnce();

    expect(stub.calls.filter((call) => call.operation === 'devices.revoke-passkey')).toHaveLength(
      1,
    );
  },
);

test('it leaves confirmation closed when a passkey becomes removable again', async () => {
  const user = userEvent.setup();
  const stub = buildStubNixie({ 'devices.list-passkeys': [buildMockPasskey({ label: 'Desk' })] });
  const desk = createPasskeyDesk();
  const nixie = { ...stub.nixie, passkeys: { ...stub.nixie.passkeys, request: desk.request } };

  const rendered = renderWithRouter(
    <>
      <PasskeyList />
      <PasskeyGate desk={desk} isNewlySignedIn={false} />
    </>,
    { nixie },
  );

  const trigger = await rendered.findByRole('button', { name: 'Remove Desk' });

  await user.click(trigger);

  stub.updateValue('devices.list-passkeys', [
    buildMockPasskey({ label: 'Desk', neededFor: ['one note'] }),
  ]);

  globalThis.dispatchEvent(new Event('visibilitychange'));

  await rendered.findByText(/Only this passkey opens one note/u);

  expect(rendered.queryByRole('dialog')).toBeNull();

  await user.click(rendered.getByRole('button', { name: 'Add a passkey' }));

  const name = await rendered.findByLabelText('Name (optional)');

  await user.click(name);

  stub.updateValue('devices.list-passkeys', [buildMockPasskey({ label: 'Desk' })]);
  globalThis.dispatchEvent(new Event('visibilitychange'));

  await expect(rendered.findByRole('button', { name: 'Remove Desk' })).resolves.toBeEnabled();

  expect(name).toHaveFocus();
});

test('it waits for the sheet after the extra press and keeps the request in flight', async () => {
  const user = userEvent.setup();
  const stub = buildStubNixie({ 'devices.list-passkeys': [buildMockPasskey({ label: 'Desk' })] });

  stub.updateResult('devices.revoke-passkey', {
    kind: 'needs-tap',
    level: 'every-time',
    hasPasskey: true,
  });

  const sheet = Promise.withResolvers<PromptEnd>();
  const tap = mock((): Promise<PromptEnd> => sheet.promise);

  tap.mockResolvedValueOnce({ kind: 'needs-press' });

  const nixie = {
    ...stub.nixie,
    passkeys: { ...stub.nixie.passkeys, prompts: { ...stub.nixie.passkeys.prompts, tap } },
  };

  const rendered = renderWithRouter(<PasskeyList />, { nixie });

  const trigger = await rendered.findByRole('button', { name: 'Remove Desk' });

  await user.click(trigger);
  await user.click(rendered.getByRole('button', { name: 'Remove the passkey' }));

  const press = await rendered.findByRole('button', { name: 'Use your passkey' });

  await user.click(press);

  expect(rendered.getByRole('button', { name: 'Keep it' })).toBeDisabled();
  expect(rendered.getByRole('button', { name: 'Remove the passkey' })).toBeDisabled();

  sheet.resolve({ kind: 'cancelled' });

  await rendered.findByRole('alert');

  expect(rendered.getByRole('button', { name: 'Keep it' })).toBeEnabled();
  expect(tap).toHaveBeenCalledTimes(2);
});
