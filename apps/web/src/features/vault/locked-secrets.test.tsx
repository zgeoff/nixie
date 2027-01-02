import { expect, test } from 'bun:test';
import type { OutputOf } from '@heynixie/contract';
import { waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createPasskeyDesk } from '../../system/passkeys/create-passkey-desk.ts';
import { PasskeyGate } from '../../system/passkeys/passkey-gate.tsx';
import type { PromptEnd } from '../../system/passkeys/types.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { render } from '../../system/test-utils/render.tsx';
import { pickField } from '../../system/utils/pick-field.ts';
import { LockedSecrets } from './locked-secrets.tsx';
import type { LockView } from './types.ts';

type ListedPasskey = OutputOf<'devices.list-passkeys'>[number];

function setupTest() {
  const stub = buildStubNixie({
    'devices.list-passkeys': [],
    'vault.read-lock': { lock: null, isSetUp: false, locked: 0 },
  });

  const sheets: PromptEnd[] = [];
  const requests: string[] = [];

  const nixie = {
    ...stub.nixie,
    passkeys: {
      prompts: {
        tap: () => Promise.resolve(sheets.shift() ?? ({ kind: 'cancelled' } as const)),
        makePasskey: () => Promise.resolve({ kind: 'cancelled' } as const),
      },
      request: () => {
        requests.push('add a passkey');

        return Promise.resolve('left' as const);
      },
    },
  };

  return {
    stub,
    sheets,
    requests,
    show: () => render(<LockedSecrets />, { nixie }),
    withPage: () =>
      renderWithRouter(<LockedSecrets passkeysPage="/security" />, {
        nixie,
        modules: [{ name: 'access', nav: [{ label: 'Passkeys', to: '/security' }] }],
      }),
    buildPasskey: (passkeyID: string, label: string): ListedPasskey => ({
      passkeyID,
      label,
      isSynced: false,
      allowedBy: 'host-code',
      addedAtMs: 1_800_000_000_000,
      lastUsedAtMs: null,
      endedAtMs: null,
      neededFor: [],
    }),
    buildView: (holderIDs: readonly string[]): LockView => ({
      salt: 'c2FsdC1vZi10aGUtdmF1bHQ',
      publicKey: 'cHVibGlj',
      publicKeyDigest: 'digest-1',
      copies: holderIDs.map((passkeyID) => ({ passkeyID, copy: 'Y29weQ' })),
      recoveryCopy: 'cmVjb3Zlcnk',
      recoveryVersion: 1,
      locked: 2,
    }),
  };
}

test('it directs ordinary registration to Passkeys when installed', async () => {
  const ctx = setupTest();
  const page = ctx.withPage();

  const link = await page.findByRole('link', { name: 'Manage passkeys' });

  expect(link).toHaveAttribute('href', '/security');
  expect(page.queryByRole('button', { name: 'Add a passkey' })).toBeNull();

  await userEvent.setup().click(link);

  await waitFor(() => {
    expect(page.router.state.location.pathname).toBe('/security');
  });
});

test('it keeps standalone registration if the configured page is unavailable', async () => {
  const ctx = setupTest();
  const page = render(<LockedSecrets passkeysPage="/security" />, { nixie: ctx.stub.nixie });

  await page.findByRole('button', { name: 'Add a passkey' });

  expect(page.queryByRole('link', { name: 'Manage passkeys' })).toBeNull();
});

test('it keeps registration with lock access beside the ordinary passkeys link', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('devices.list-passkeys', [ctx.buildPasskey('passkey-1', 'Porch tablet')]);

  ctx.stub.updateValue('vault.read-lock', {
    lock: ctx.buildView(['passkey-1']),
    isSetUp: true,
    locked: 2,
  });

  const page = ctx.withPage();

  await page.findByRole('link', { name: 'Manage passkeys' });

  expect(page.getByRole('button', { name: 'Add a passkey for Vault' })).toBeEnabled();
});

test('it asks you to add a passkey first when you have none, and opens the page that adds one', async () => {
  const ctx = setupTest();
  const rendered = ctx.show();

  await rendered.findByText('Add a passkey first. It is what will open your locked secrets.');
  await userEvent.click(rendered.getByRole('button', { name: 'Add a passkey' }));

  expect({
    requests: ctx.requests,
    setUp: rendered.queryByRole('button', { name: 'Set up locks' }),
  }).toStrictEqual({ requests: ['add a passkey'], setUp: null });
});

test('it names the only passkey you can use to set up locks', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('devices.list-passkeys', [ctx.buildPasskey('passkey-1', 'Porch tablet')]);

  const rendered = ctx.show();

  const form = await rendered.findByRole('form', { name: 'Set up locks' });

  expect(form).toHaveTextContent('Porch tablet');
  expect(rendered.getByRole('button', { name: 'Add another passkey' })).toBeEnabled();
});

test('it offers to set up locks with one of your passkeys, and none that you removed', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('devices.list-passkeys', [
    ctx.buildPasskey('passkey-1', 'Shed laptop'),
    { ...ctx.buildPasskey('passkey-2', 'Lost phone'), endedAtMs: 1_800_000_000_000 },
    ctx.buildPasskey('passkey-3', 'Greenhouse tablet'),
  ]);

  const rendered = ctx.show();

  await rendered.findByRole('button', { name: 'Set up locks' });

  const names = rendered.getAllByRole('option').map((option) => option.textContent);

  expect({
    names,
    recovery: rendered.queryByRole('button', { name: 'Make a new recovery code' }),
  }).toStrictEqual({ names: ['Shed laptop', 'Greenhouse tablet'], recovery: null });
});

test('it submits the passkey named after the one you chose was removed', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();
  const remaining = ctx.buildPasskey('passkey-2', 'Orchard tablet');

  ctx.stub.updateValue('devices.list-passkeys', [
    ctx.buildPasskey('passkey-1', 'Barn phone'),
    remaining,
  ]);

  const rendered = ctx.show();

  const select = await rendered.findByRole('combobox', { name: 'Passkey' });

  await user.selectOptions(select, 'Barn phone');

  ctx.stub.updateValue('devices.list-passkeys', [remaining]);
  globalThis.dispatchEvent(new Event('visibilitychange'));

  await rendered.findByText('Orchard tablet', { selector: 'strong' });
  await user.click(rendered.getByRole('button', { name: 'Set up locks' }));
  await rendered.findByRole('alert');

  const input = pickField(ctx.stub.askedTaps[0], 'input');

  expect(pickField(input, 'passkeyID')).toBe('passkey-2');
});

test('it drops setup when the passkey you chose and all others are removed', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();

  ctx.stub.updateValue('devices.list-passkeys', [
    ctx.buildPasskey('passkey-1', 'Barn phone'),
    ctx.buildPasskey('passkey-2', 'Orchard tablet'),
  ]);

  const rendered = ctx.show();

  const select = await rendered.findByRole('combobox', { name: 'Passkey' });

  await user.selectOptions(select, 'Barn phone');

  ctx.stub.updateValue('devices.list-passkeys', []);
  globalThis.dispatchEvent(new Event('visibilitychange'));

  await rendered.findByRole('button', { name: 'Add a passkey' });

  expect(rendered.queryByRole('form', { name: 'Set up locks' })).toBeNull();
});

test('it offers a copy to a passkey that holds none, by another passkey or by the recovery code', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('devices.list-passkeys', [
    ctx.buildPasskey('passkey-1', 'Shed laptop'),
    ctx.buildPasskey('passkey-2', 'Greenhouse tablet'),
  ]);

  ctx.stub.updateValue('vault.read-lock', {
    lock: ctx.buildView(['passkey-1']),
    isSetUp: true,
    locked: 2,
  });

  const rendered = ctx.show();

  await rendered.findByText('2 secrets are locked.');

  expect(rendered.getAllByRole('form')).toHaveLength(1);

  const form = within(
    rendered.getByRole('form', { name: 'Let Greenhouse tablet open locked secrets' }),
  );

  expect(form.getByText('Greenhouse tablet opens no locked secret yet.')).toBeVisible();
  expect(form.getByRole('button', { name: 'Use a passkey that does' })).toBeEnabled();
  expect(form.getByLabelText('Recovery code')).toBeVisible();
  expect(form.getByRole('button', { name: 'Use the recovery code' })).toBeEnabled();
});

test('it takes only the recovery code when no passkey holds a copy', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('devices.list-passkeys', [ctx.buildPasskey('passkey-1', 'Shed laptop')]);
  ctx.stub.updateValue('vault.read-lock', { lock: ctx.buildView([]), isSetUp: true, locked: 2 });

  const rendered = ctx.show();

  await rendered.findByText('Shed laptop opens no locked secret yet.');

  expect(rendered.queryByRole('button', { name: 'Use a passkey that does' })).toBeNull();
  expect(rendered.getByRole('button', { name: 'Make a new recovery code' })).toBeDisabled();

  expect(
    rendered.getByText('Use your current recovery code to give a passkey access first.'),
  ).toBeVisible();
});

test('it says that a typed text is no recovery code, and asks nixie for nothing', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('devices.list-passkeys', [ctx.buildPasskey('passkey-1', 'Shed laptop')]);
  ctx.stub.updateValue('vault.read-lock', { lock: ctx.buildView([]), isSetUp: true, locked: 2 });

  const rendered = ctx.show();

  const field = await rendered.findByLabelText('Recovery code');

  await userEvent.type(field, 'ABCD EFGH');
  await userEvent.click(rendered.getByRole('button', { name: 'Use the recovery code' }));

  const alert = await rendered.findByRole('alert');

  expect({ alert: alert.textContent, asked: ctx.stub.askedTaps }).toStrictEqual({
    alert: 'That is no recovery code. It has 52 letters and digits, in groups of 4.',
    asked: [],
  });
});

test('it says that every passkey opens your locked secrets once each holds a copy', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('devices.list-passkeys', [
    ctx.buildPasskey('passkey-1', 'Shed laptop'),
    ctx.buildPasskey('passkey-2', 'Greenhouse tablet'),
  ]);

  ctx.stub.updateValue('vault.read-lock', {
    lock: ctx.buildView(['passkey-1', 'passkey-2']),
    isSetUp: true,
    locked: 2,
  });

  const rendered = ctx.show();

  await rendered.findByText('Every passkey opens your locked secrets.');

  expect(rendered.queryByLabelText('Recovery code')).toBeNull();
  expect(rendered.getByRole('button', { name: 'Make a new recovery code' })).toBeEnabled();
});

test('it shows the recovery code of new locks until you leave the page', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('devices.list-passkeys', [ctx.buildPasskey('passkey-1', 'Shed laptop')]);
  ctx.stub.updateValue('vault.set-up-lock', { publicKeyDigest: 'digest-1', recoveryVersion: 1 });

  ctx.stub.updateAskedTap({
    kind: 'asked',
    options: {
      challenge: 'challenge-1',
      rpId: 'nixie.example',
      timeout: 300_000,
      allowCredentials: [{ id: 'fern', type: 'public-key' }],
      userVerification: 'required',
    },
    passkeys: [{ passkeyID: 'passkey-1', credentialID: 'fern' }],
    tapKey: { salt: 'c2FsdC1vZi10aGUtdmF1bHQ', copies: [] },
  });

  ctx.sheets.push({
    kind: 'answered',
    response: { id: 'fern' },
    credentialID: 'fern',
    derived: new Uint8Array(32).fill(7),
  });

  const gate = ctx.stub.hold('vault.set-up-lock');
  const rendered = ctx.show();

  const setUp = await rendered.findByRole('button', { name: 'Set up locks' });

  await userEvent.click(setUp);

  const sent = await waitFor(
    () => {
      const call = ctx.stub.calls.find((made) => made.operation === 'vault.set-up-lock');

      expect(call).toBeDefined();

      return call;
    },
    { timeout: 4000 },
  );

  // nixie now holds the copy that the page made for the code
  ctx.stub.updateValue('vault.read-lock', {
    isSetUp: true,
    locked: 2,
    lock: {
      ...ctx.buildView(['passkey-1']),
      recoveryCopy: String(pickField(sent?.input, 'recoveryCopy')),
    },
  });

  gate.resolve();

  const code = await rendered.findByLabelText('Recovery code');

  expect(code.textContent).toMatch(/^(?:[A-Z2-7]{4} ){12}[A-Z2-7]{4}$/u);

  rendered.unmount();

  const again = ctx.show();

  await again.findByText('Every passkey opens your locked secrets.');

  expect(again.queryByLabelText('Recovery code')).toBeNull();
});

test('it takes the recovery code off the page once another tab replaced it', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('devices.list-passkeys', [ctx.buildPasskey('passkey-1', 'Shed laptop')]);
  ctx.stub.updateValue('vault.set-up-lock', { publicKeyDigest: 'digest-1', recoveryVersion: 1 });

  ctx.stub.updateAskedTap({
    kind: 'asked',
    options: {
      challenge: 'challenge-1',
      rpId: 'nixie.example',
      timeout: 300_000,
      allowCredentials: [{ id: 'fern', type: 'public-key' }],
      userVerification: 'required',
    },
    passkeys: [{ passkeyID: 'passkey-1', credentialID: 'fern' }],
    tapKey: { salt: 'c2FsdC1vZi10aGUtdmF1bHQ', copies: [] },
  });

  ctx.sheets.push({
    kind: 'answered',
    response: { id: 'fern' },
    credentialID: 'fern',
    derived: new Uint8Array(32).fill(7),
  });

  const gate = ctx.stub.hold('vault.set-up-lock');
  const rendered = ctx.show();

  const setUp = await rendered.findByRole('button', { name: 'Set up locks' });

  await userEvent.click(setUp);

  const sent = await waitFor(
    () => {
      const call = ctx.stub.calls.find((made) => made.operation === 'vault.set-up-lock');

      expect(call).toBeDefined();

      return call;
    },
    { timeout: 4000 },
  );

  // nixie now holds the copy that the page made for the code
  ctx.stub.updateValue('vault.read-lock', {
    isSetUp: true,
    locked: 2,
    lock: {
      ...ctx.buildView(['passkey-1']),
      recoveryCopy: String(pickField(sent?.input, 'recoveryCopy')),
    },
  });

  gate.resolve();

  await rendered.findByLabelText('Recovery code');

  ctx.stub.updateValue('vault.read-lock', {
    isSetUp: true,
    locked: 2,
    lock: { ...ctx.buildView(['passkey-1']), recoveryVersion: 2 },
  });

  // the browser reads the locks again when you come back to the page
  globalThis.dispatchEvent(new Event('visibilitychange'));

  await rendered.findByText(/was replaced, so it opens nothing now/u);

  expect(rendered.queryByLabelText('Recovery code')).toBeNull();
});

test.each([
  ['vault.read-lock', /^Your locks did not load\./u],
  ['devices.list-passkeys', /^Your passkeys did not load\./u],
] as const)(
  'it keeps the recovery code you typed when %s fails later',
  async (operation, problem) => {
    const ctx = setupTest();

    ctx.stub.updateValue('devices.list-passkeys', [ctx.buildPasskey('passkey-1', 'Shed laptop')]);
    ctx.stub.updateValue('vault.read-lock', { lock: ctx.buildView([]), isSetUp: true, locked: 2 });

    const rendered = ctx.show();

    const field = await rendered.findByLabelText('Recovery code');

    await userEvent.type(field, 'PEAR');

    ctx.stub.updateResult(operation, { kind: 'unreachable', operation });
    globalThis.dispatchEvent(new Event('visibilitychange'));

    await rendered.findByText(problem);

    expect(rendered.queryByDisplayValue('PEAR')).toBeInTheDocument();
  },
);

test('it no longer says that every passkey opens your secrets once the passkeys fail to load', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('devices.list-passkeys', [ctx.buildPasskey('passkey-1', 'Shed laptop')]);

  ctx.stub.updateValue('vault.read-lock', {
    lock: ctx.buildView(['passkey-1']),
    isSetUp: true,
    locked: 2,
  });

  const rendered = ctx.show();

  await rendered.findByText('Every passkey opens your locked secrets.');

  ctx.stub.updateResult('devices.list-passkeys', {
    kind: 'unreachable',
    operation: 'devices.list-passkeys',
  });

  globalThis.dispatchEvent(new Event('visibilitychange'));

  await rendered.findByText(/^Your passkeys did not load\./u);

  expect(rendered.queryByText('Every passkey opens your locked secrets.')).toBeNull();
});

test.each(['vault.read-lock', 'devices.list-passkeys'] as const)(
  'it reads %s again on a press when it did not load',
  async (operation) => {
    const ctx = setupTest();

    ctx.stub.updateResult(operation, { kind: 'unreachable', operation });

    const rendered = ctx.show();

    const again = await rendered.findByRole('button', { name: 'Try again' });

    ctx.stub.updateValue('vault.read-lock', { lock: null, isSetUp: false, locked: 0 });
    ctx.stub.updateValue('devices.list-passkeys', []);

    await userEvent.click(again);
    await rendered.findByText('Add a passkey first. It is what will open your locked secrets.');

    expect(rendered.queryByRole('alert')).toBeNull();
  },
);

test.each([
  { holders: ['passkey-1'], end: 'asks to give the new passkey access', dialog: 'Passkey added' },
  { holders: ['passkey-1', 'passkey-2'], end: 'closes', dialog: undefined },
])('it $end after Vault adds one and $holders open your locks', async (row) => {
  const ctx = setupTest();
  const user = userEvent.setup();
  const desk = createPasskeyDesk();
  const old = ctx.buildPasskey('passkey-1', 'Shed laptop');

  ctx.stub.updateAddedPasskey({ kind: 'added', passkeyID: 'passkey-2', ended: [] });
  ctx.stub.updateValue('devices.list-passkeys', [old]);

  ctx.stub.updateValue('vault.read-lock', {
    lock: ctx.buildView(['passkey-1']),
    isSetUp: true,
    locked: 2,
  });

  const nixie = {
    ...ctx.stub.nixie,
    passkeys: {
      prompts: {
        tap: () =>
          Promise.resolve<PromptEnd>({
            kind: 'answered',
            response: { id: 'fern' },
            credentialID: 'fern',
            derived: null,
          }),
        makePasskey: () =>
          Promise.resolve<PromptEnd>({
            kind: 'answered',
            response: { id: 'moss' },
            credentialID: 'moss',
            derived: null,
          }),
      },
      request: desk.request,
    },
  };

  const rendered = render(
    <>
      <LockedSecrets />
      <PasskeyGate desk={desk} isNewlySignedIn={false} />
    </>,
    { nixie },
  );

  const add = await rendered.findByRole('button', { name: 'Add a passkey for Vault' });

  await user.click(add);

  const allow = await rendered.findByRole('button', { name: 'Add with a passkey' });

  ctx.stub.updateValue('devices.list-passkeys', [old, ctx.buildPasskey('passkey-2', 'Moss phone')]);

  ctx.stub.updateValue('vault.read-lock', {
    lock: ctx.buildView(row.holders),
    isSetUp: true,
    locked: 2,
  });

  await user.click(allow);

  await waitFor(() => {
    expect(rendered.queryByText('Checking your locks…')).toBeNull();
    expect(rendered.queryByRole('dialog', { name: 'Add a passkey' })).toBeNull();
    expect(rendered.queryByRole('dialog')?.getAttribute('aria-label')).toBe(row.dialog);
  });

  expect(ctx.stub.askedTaps).toStrictEqual([{ kind: 'add-passkey' }]);

  expect(ctx.stub.passkeyAdds.begun).toStrictEqual([
    { by: { kind: 'tap', evidence: { id: 'fern' } }, endsOthers: false },
  ]);
});

test('it offers access to the passkey that Vault added, when another tab added one after it', async () => {
  const ctx = setupTest();
  const desk = createPasskeyDesk();
  const old = ctx.buildPasskey('passkey-1', 'Shed laptop');

  ctx.stub.updateAddedPasskey({ kind: 'added', passkeyID: 'passkey-2', ended: [] });
  ctx.stub.updateValue('devices.list-passkeys', [old]);

  ctx.stub.updateValue('vault.read-lock', {
    lock: ctx.buildView(['passkey-1']),
    isSetUp: true,
    locked: 2,
  });

  const answered: PromptEnd = {
    kind: 'answered',
    response: { id: 'moss' },
    credentialID: 'moss',
    derived: null,
  };

  const nixie = {
    ...ctx.stub.nixie,
    passkeys: {
      prompts: {
        tap: () => Promise.resolve(answered),
        makePasskey: () => Promise.resolve(answered),
      },
      request: desk.request,
    },
  };

  const rendered = render(
    <>
      <LockedSecrets />
      <PasskeyGate desk={desk} isNewlySignedIn={false} />
    </>,
    { nixie },
  );

  const add = await rendered.findByRole('button', { name: 'Add a passkey for Vault' });

  await userEvent.click(add);

  const allow = await rendered.findByRole('button', { name: 'Add with a passkey' });

  ctx.stub.updateValue('devices.list-passkeys', [
    old,
    ctx.buildPasskey('passkey-2', 'Moss phone'),
    ctx.buildPasskey('passkey-3', 'Fern tablet'),
  ]);

  await userEvent.click(allow);

  const next = await rendered.findByRole('dialog', { name: 'Passkey added' });

  expect(next).toHaveTextContent('Moss phone opens no locked secret yet.');
});
