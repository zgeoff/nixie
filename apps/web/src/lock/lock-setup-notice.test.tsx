import { expect, onTestFinished, test } from 'bun:test';
import { onlineManager } from '@tanstack/react-query';
import userEvent from '@testing-library/user-event';
import { http } from 'msw';
import { createDeviceSession } from '../test-utils/create-device-session';
import { server } from '../test-utils/mocks/server';
import { store } from '../test-utils/mocks/store';
import { render } from '../test-utils/render';
import { LockSetupNotice } from './lock-setup-notice';

async function setupTest() {
  await createDeviceSession();

  return { user: userEvent.setup() };
}

test('it says that no passkey holds a copy once the list of passkeys has loaded without one', async () => {
  await setupTest();

  await store.passkeyRows.create({ credentialID: 'cred-hall', label: 'Hall key' });

  const rendered = render(<LockSetupNotice credentialID="cred-hall" reason="no_copy" />);

  const alert = await rendered.findByText(/No passkey holds a copy now\./u);

  expect(alert.textContent).toBe(
    'The passkey you tapped holds no copy of the vault lock key, so it cannot open a locked entry. Nothing changed. No passkey holds a copy now.',
  );
});

test('it says that it is checking while the list of passkeys refreshes, and claims nothing from the list it read before', async () => {
  const ctx = await setupTest();

  const rendered = render(<LockSetupNotice credentialID="cred-hall" reason="no_copy" />);

  await rendered.findByText(/No passkey holds a copy now\./u);

  // the next read of the list waits, and then finds the copy that another session added
  const refresh = Promise.withResolvers<undefined>();

  server.use(
    http.post('*/rpc/passkeys/list', async () => {
      await refresh.promise;
    }),
  );

  await store.passkeyRows.create({
    credentialID: 'cred-desk',
    label: 'Desk key',
    hasLockCopy: true,
  });

  // a setup with an empty recovery code fails before any call, and its end refreshes the list
  await ctx.user.click(rendered.getByRole('button', { name: 'Set up with the recovery code' }));

  const pending = await rendered.findByText(/Checking which of your passkeys hold a copy/u);

  const pendingText = pending.textContent;

  refresh.resolve(undefined);

  const settled = await rendered.findByText(/Desk key/u);

  expect({ pendingText, settledText: settled.textContent }).toStrictEqual({
    pendingText:
      'The passkey you tapped holds no copy of the vault lock key, so it cannot open a locked entry. Nothing changed. Checking which of your passkeys hold a copy…',
    settledText:
      'The passkey you tapped holds no copy of the vault lock key, so it cannot open a locked entry. Nothing changed. Try again with a passkey that holds a copy: Desk key.',
  });
});

test('it says that the list of passkeys did not load while the device is offline and no list was read', async () => {
  await setupTest();

  onlineManager.setOnline(false);

  onTestFinished(() => {
    onlineManager.setOnline(true);
  });

  const rendered = render(<LockSetupNotice credentialID="cred-hall" reason="no_copy" />);

  const alert = await rendered.findByRole('alert');

  expect(alert.textContent).toBe(
    'The passkey you tapped holds no copy of the vault lock key, so it cannot open a locked entry. Nothing changed. The list of your passkeys did not load, so this page cannot say which ones hold a copy. Reload to see them.',
  );
});

test('it claims nothing from the list it read before, while the device is offline and the refresh waits', async () => {
  const ctx = await setupTest();

  const rendered = render(<LockSetupNotice credentialID="cred-hall" reason="no_copy" />);

  await rendered.findByText(/No passkey holds a copy now\./u);

  onlineManager.setOnline(false);

  onTestFinished(() => {
    onlineManager.setOnline(true);
  });

  // a setup with an empty recovery code fails before any call, and its end refreshes the list
  await ctx.user.click(rendered.getByRole('button', { name: 'Set up with the recovery code' }));

  const waiting = await rendered.findByText(/The list of your passkeys did not load/u);

  expect(waiting.textContent).toBe(
    'The passkey you tapped holds no copy of the vault lock key, so it cannot open a locked entry. Nothing changed. The list of your passkeys did not load, so this page cannot say which ones hold a copy. Reload to see them.',
  );
});
