import { expect, mock, test } from 'bun:test';
import { waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { PromptEnd } from '../../system/passkeys/types.ts';
import { RequestSignOutContext } from '../../system/session/request-sign-out-context.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { BrowserList } from './browser-list.tsx';
import { buildMockSession } from './test-utils/build-mock-session.ts';

test('it shows the kind of each browser, and on your own row what ends when you sign it out', async () => {
  const stub = buildStubNixie({
    'devices.list': [
      buildMockSession({ sessionID: 'phone', deviceName: 'Phone', createdAtMs: 1 }),
      buildMockSession({
        sessionID: 'laptop',
        deviceName: 'Laptop',
        isThisOne: true,
        createdAtMs: 2,
      }),
      buildMockSession({
        sessionID: 'porch',
        deviceName: 'Porch tablet',
        issuedOn: 'laptop',
        createdAtMs: 3,
      }),
      buildMockSession({
        sessionID: 'screen',
        deviceName: 'Hall screen',
        sessionKind: 'screen',
        issuedOn: 'gone',
        createdAtMs: 4,
      }),
    ],
  });

  const rendered = render(<BrowserList />, { nixie: stub.nixie });

  await rendered.findByRole('listitem', { name: 'Laptop' });

  const rows = rendered.getAllByRole('listitem').map((row) => row.textContent);

  expect(rows).toStrictEqual([
    expect.stringMatching(
      /^LaptopThis browser · Signed in .+This also signs out “Porch tablet”, signed in from it\.It may also sign out “Hall screen”, because the browser that signed it in is gone\.$/u,
    ),
    expect.stringMatching(/^PhoneBrowser · Last used .+Sign out$/u),
    expect.stringMatching(/^Porch tabletBrowser · Last used .+Sign out$/u),
    expect.stringMatching(/^Hall screenScreen · Last used .+Sign out$/u),
  ]);
});

test('it uses the session’s sign-out dialog for this browser and preserves related device names', async () => {
  const user = userEvent.setup();
  const request = mock(() => {});

  const stub = buildStubNixie({
    'devices.list': [
      buildMockSession({ sessionID: 'desk', deviceName: 'Workroom', isThisOne: true }),
      buildMockSession({ sessionID: 'lamp', deviceName: 'Reading lamp', issuedOn: 'desk' }),
    ],
  });

  const rendered = render(
    <RequestSignOutContext value={request}>
      <BrowserList />
    </RequestSignOutContext>,
    { nixie: stub.nixie },
  );

  const signOut = await rendered.findByRole('button', { name: 'Sign out this browser' });

  expect(rendered.getByRole('listitem', { name: 'Workroom' })).toHaveTextContent(
    'This also signs out “Reading lamp”',
  );

  await user.click(signOut);

  expect(request).toHaveBeenCalledOnce();
  expect(stub.calls).toStrictEqual([{ operation: 'devices.list', input: {} }]);
});

test('it tells two browsers with one name apart in the row and on its buttons', async () => {
  const stub = buildStubNixie({
    'devices.list': [
      buildMockSession({ sessionID: 's3bd17g0-8q', deviceName: 'Shelf' }),
      buildMockSession({ sessionID: 'z2mw10tk-46', deviceName: 'Shelf' }),
    ],
  });

  const rendered = render(<BrowserList />, { nixie: stub.nixie });

  await rendered.findByRole('button', { name: 'Sign out Shelf (s3bd17g0)' });

  expect(rendered.getByRole('listitem', { name: 'Shelf (z2mw10tk)' })).toBeInTheDocument();
});

test('it signs nothing out when you keep the browser signed in', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'devices.list': [buildMockSession({ sessionID: 'phone', deviceName: 'Phone' })],
  });

  const rendered = render(<BrowserList />, { nixie: stub.nixie });

  const signOut = await rendered.findByRole('button', { name: 'Sign out Phone' });

  await user.click(signOut);
  await user.click(rendered.getByRole('button', { name: 'Keep it signed in' }));

  expect(rendered.getByRole('button', { name: 'Sign out Phone' })).toBeInTheDocument();
  expect(stub.calls).toStrictEqual([{ operation: 'devices.list', input: {} }]);
});

test('it drops the row of a browser that ended while you confirmed its sign-out', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie(
    {
      'devices.list': [
        buildMockSession({ sessionID: 'laptop', deviceName: 'Laptop', isThisOne: true }),
        buildMockSession({ sessionID: 'phone', deviceName: 'Phone' }),
      ],
    },
    {
      'devices.revoke': {
        kind: 'refused',
        actionID: 'action-1',
        refusal: { kind: 'not-found' },
        sentence: 'No signed-in device has that session ID.',
      },
    },
  );

  const rendered = render(<BrowserList />, { nixie: stub.nixie });

  const signOut = await rendered.findByRole('button', { name: 'Sign out Phone' });

  await user.click(signOut);

  stub.updateValue('devices.list', [
    buildMockSession({ sessionID: 'laptop', deviceName: 'Laptop', isThisOne: true }),
  ]);

  await user.click(rendered.getByRole('button', { name: 'Sign it out' }));

  await waitFor(() => {
    expect(rendered.queryByRole('listitem', { name: 'Phone' })).toBeNull();
  });

  expect(rendered.getByRole('listitem', { name: 'Laptop' })).toBeInTheDocument();
});

test('it names every browser that ends before you confirm, your own too, and what nixie ended after', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'devices.list': [
      buildMockSession({ sessionID: 'phone', deviceName: 'Phone', createdAtMs: 1 }),
      buildMockSession({
        sessionID: 'porch',
        deviceName: 'Porch',
        issuedOn: 'phone',
        createdAtMs: 2,
      }),
      buildMockSession({
        sessionID: 'laptop',
        deviceName: 'Laptop',
        issuedOn: 'porch',
        isThisOne: true,
        createdAtMs: 3,
      }),
      buildMockSession({
        sessionID: 'attic',
        deviceName: 'Attic',
        issuedOn: 'gone',
        createdAtMs: 4,
      }),
    ],

    // one signed in since the page read the list
    'devices.revoke': { ended: ['Phone', 'Porch', 'Shed'] },
  });

  const rendered = render(<BrowserList />, { nixie: stub.nixie });

  const signOut = await rendered.findByRole('button', { name: 'Sign out Phone' });

  await user.click(signOut);

  const asked = rendered.getByRole('dialog', { name: 'Sign out Phone?' });
  const said = [...asked.querySelectorAll('p')].map((line) => line.textContent);

  stub.updateValue('devices.list', [
    buildMockSession({ sessionID: 'laptop', deviceName: 'Laptop', isThisOne: true }),
  ]);

  await user.click(rendered.getByRole('button', { name: 'Sign it out' }));

  const status = await rendered.findByRole('status');

  expect({ said, status: status.textContent }).toStrictEqual({
    said: [
      'This also signs out “Porch”, signed in from it.',
      'It may also sign out “Attic”, because the browser that signed it in is gone.',
      'This browser was signed in from it, so it ends too. You then need a code from nixie enrol-code, which you run on the host.',
    ],
    status: 'Signed out “Phone”, “Porch” and “Shed”.',
  });

  expect(stub.calls).toContainEqual({
    operation: 'devices.revoke',
    input: { sessionID: 'phone' },
    clientActionID: expect.any(String),
  });
});

test('it keeps the browser listed for another try when the sign-out fails', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'devices.list': [buildMockSession({ sessionID: 'desk', deviceName: 'Desk' })],
  });

  const rendered = render(<BrowserList />, { nixie: stub.nixie });

  const signOut = await rendered.findByRole('button', { name: 'Sign out Desk' });

  await user.click(signOut);
  await user.click(rendered.getByRole('button', { name: 'Sign it out' }));

  const alert = await rendered.findByRole('alert');

  expect(alert).toHaveTextContent('It was not signed out.');

  stub.updateValue('devices.revoke', { ended: ['Desk'] });

  await user.click(rendered.getByRole('button', { name: 'Sign it out' }));

  await expect(rendered.findByText('Signed out “Desk”.')).resolves.toBeInTheDocument();
});

test('it still says what a sign-out ended when the list does not load after it', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'devices.list': [buildMockSession({ sessionID: 'desk', deviceName: 'Desk' })],
    'devices.revoke': { ended: ['Desk'] },
  });

  const rendered = render(<BrowserList />, { nixie: stub.nixie });

  const signOut = await rendered.findByRole('button', { name: 'Sign out Desk' });

  await user.click(signOut);

  stub.updateResult('devices.list', {
    kind: 'failed',
    actionID: 'action-1',
    reason: 'the store is busy',
  });

  await user.click(rendered.getByRole('button', { name: 'Sign it out' }));

  const alert = await rendered.findByRole('alert');

  expect(alert).toHaveTextContent('The browsers did not load.');
  expect(rendered.getByRole('status')).toHaveTextContent('Signed out “Desk”.');
  expect(rendered.getByRole('heading', { name: 'Last known devices' })).toBeInTheDocument();
});

test('it reads the browsers again when they did not load', async () => {
  const user = userEvent.setup();
  const stub = buildStubNixie({});
  const rendered = render(<BrowserList />, { nixie: stub.nixie });

  const again = await rendered.findByRole('button', { name: 'Try again' });

  stub.updateValue('devices.list', [buildMockSession({ deviceName: 'Desk' })]);

  await user.click(again);

  await expect(rendered.findByRole('listitem', { name: 'Desk' })).resolves.toBeInTheDocument();
});

test('it puts this browser first and shows when another browser was last used and why it is locked', async () => {
  const stub = buildStubNixie({
    'devices.list': [
      buildMockSession({ sessionID: 'phone', deviceName: 'Phone', lock: 'idle' }),
      buildMockSession({ sessionID: 'desk', deviceName: 'Desk', isThisOne: true }),
    ],
  });

  const rendered = render(<BrowserList />, { nixie: stub.nixie });

  const phone = await rendered.findByRole('listitem', { name: 'Phone' });

  expect(rendered.getAllByRole('listitem')[0]).toHaveTextContent('This browser');
  expect(phone).toHaveTextContent('Locked automatically');
  expect(phone).toHaveTextContent('Last used');
});

test('it returns focus to the same sign-out button on Escape', async () => {
  const user = userEvent.setup();
  const stub = buildStubNixie({ 'devices.list': [buildMockSession({ deviceName: 'Phone' })] });
  const rendered = render(<BrowserList />, { nixie: stub.nixie });

  const trigger = await rendered.findByRole('button', { name: 'Sign out Phone' });

  await user.click(trigger);

  expect(rendered.getByRole('button', { name: 'Keep it signed in' })).toHaveFocus();

  await user.keyboard('{Escape}');

  expect(rendered.getByRole('button', { name: 'Sign out Phone' })).toHaveFocus();
  expect(stub.calls).toStrictEqual([{ operation: 'devices.list', input: {} }]);
});

test('it lets you keep a browser signed in before a second passkey press', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'devices.list': [buildMockSession({ sessionID: 'phone', deviceName: 'Phone' })],
  });

  stub.updateResult('devices.revoke', {
    kind: 'needs-tap',
    level: 'every-time',
    hasPasskey: true,
  });

  const tap = mock((): Promise<PromptEnd> => Promise.resolve({ kind: 'needs-press' }));

  const nixie = {
    ...stub.nixie,
    passkeys: { ...stub.nixie.passkeys, prompts: { ...stub.nixie.passkeys.prompts, tap } },
  };

  const rendered = render(<BrowserList />, { nixie });

  const trigger = await rendered.findByRole('button', { name: 'Sign out Phone' });

  await user.click(trigger);
  await user.click(rendered.getByRole('button', { name: 'Sign it out' }));
  await rendered.findByRole('button', { name: 'Use your passkey' });

  expect(rendered.getByRole('button', { name: 'Keep it signed in' })).toHaveFocus();

  await user.keyboard('{Escape}');

  expect(trigger).toHaveFocus();
  expect(rendered.queryByRole('dialog')).toBeNull();
  expect(tap).toHaveBeenCalledOnce();
});
