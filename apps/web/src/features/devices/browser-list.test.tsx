import { expect, test } from 'bun:test';
import { waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { BrowserList } from './browser-list.tsx';
import { buildMockSession } from './test-utils/build-mock-session.ts';

test('it puts the browser in use first, offers no sign-out for it, and says what it knows of each other', async () => {
  const stub = buildStubNixie({
    'devices.list': [
      buildMockSession({ sessionID: 'porch', deviceName: 'Porch tablet', issuedOn: 'laptop' }),
      buildMockSession({
        sessionID: 'screen',
        deviceName: 'Hall screen',
        sessionKind: 'screen',
        issuedOn: 'gone',
        lock: 'idle',
      }),
      buildMockSession({ sessionID: 'laptop', deviceName: 'Laptop', isThisOne: true }),
    ],
  });

  const rendered = render(<BrowserList />, { nixie: stub.nixie });

  await rendered.findByRole('list', { name: 'Browsers' });

  const rows = rendered.getAllByRole('listitem').map((row) => row.textContent);

  expect(rows).toStrictEqual([
    expect.stringMatching(/^LaptopThis browser · Last used .*stay signed in\.Rename$/u),
    expect.stringMatching(/^Porch tabletLast used [^·]* · Signed in from LaptopRenameSign out$/u),
    expect.stringMatching(
      /^Hall screenscreen · Locked · Last used [^·]* · Signed in from a browser that is signed out nowRenameSign out$/u,
    ),
  ]);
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

test('it renames a browser in place', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'devices.list': [buildMockSession({ sessionID: 'laptop', deviceName: 'Laptop' })],
    'devices.rename': null,
  });

  const rendered = render(<BrowserList />, { nixie: stub.nixie });

  const rename = await rendered.findByRole('button', { name: 'Rename Laptop' });

  await user.click(rename);

  const field = rendered.getByRole('textbox', { name: 'New name' });

  await user.clear(field);
  await user.type(field, '  Porch laptop ');

  stub.updateValue('devices.list', [
    buildMockSession({ sessionID: 'laptop', deviceName: 'Porch laptop' }),
  ]);

  await user.click(rendered.getByRole('button', { name: 'Save' }));
  await rendered.findByRole('listitem', { name: 'Porch laptop' });

  expect(stub.calls).toContainEqual({
    operation: 'devices.rename',
    input: { sessionID: 'laptop', deviceName: 'Porch laptop' },
    clientActionID: expect.any(String),
  });

  expect(rendered.queryByRole('textbox')).toBeNull();
});

test('it changes nothing when you cancel a rename or a sign-out', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'devices.list': [buildMockSession({ sessionID: 'phone', deviceName: 'Phone' })],
  });

  const rendered = render(<BrowserList />, { nixie: stub.nixie });

  const rename = await rendered.findByRole('button', { name: 'Rename Phone' });

  await user.click(rename);
  await user.click(rendered.getByRole('button', { name: 'Cancel' }));
  await user.click(rendered.getByRole('button', { name: 'Sign out Phone' }));
  await user.click(rendered.getByRole('button', { name: 'Keep it signed in' }));

  expect(rendered.getByRole('button', { name: 'Sign out Phone' })).toBeInTheDocument();
  expect(stub.calls).toStrictEqual([{ operation: 'devices.list', input: {} }]);
});

test('it drops the row of a browser that ended while you renamed it', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie(
    {
      'devices.list': [
        buildMockSession({ sessionID: 'laptop', deviceName: 'Laptop', isThisOne: true }),
        buildMockSession({ sessionID: 'phone', deviceName: 'Phone' }),
      ],
    },
    {
      'devices.rename': {
        kind: 'refused',
        actionID: 'action-1',
        refusal: { kind: 'not-found' },
        sentence: 'No signed-in device has that session ID.',
      },
    },
  );

  const rendered = render(<BrowserList />, { nixie: stub.nixie });

  const rename = await rendered.findByRole('button', { name: 'Rename Phone' });

  await user.click(rename);

  stub.updateValue('devices.list', [
    buildMockSession({ sessionID: 'laptop', deviceName: 'Laptop', isThisOne: true }),
  ]);

  await user.click(rendered.getByRole('button', { name: 'Save' }));
  await rendered.findByRole('button', { name: 'Rename Laptop' });

  await waitFor(() => {
    expect(rendered.queryByRole('listitem', { name: 'Phone' })).toBeNull();
  });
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

  const asked = rendered.getByRole('group', { name: 'Sign out Phone' });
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
});

test('it reads the browsers again when they did not load', async () => {
  const user = userEvent.setup();
  const stub = buildStubNixie({});
  const rendered = render(<BrowserList />, { nixie: stub.nixie });

  const again = await rendered.findByRole('button', { name: 'Load them again' });

  stub.updateValue('devices.list', [buildMockSession({ deviceName: 'Desk' })]);

  await user.click(again);

  await expect(rendered.findByRole('listitem', { name: 'Desk' })).resolves.toBeInTheDocument();
});
