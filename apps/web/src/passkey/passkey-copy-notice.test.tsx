import { expect, test } from 'bun:test';
import { store } from '../mocks/store';
import { createDeviceSession } from '../test-utils/create-device-session';
import { render } from '../test-utils/render';
import { PasskeyCopyNotice } from './passkey-copy-notice';
import { PasskeyList } from './passkey-list';

async function setupTest() {
  await createDeviceSession();
}

test('it says that the new passkey holds no copy and offers the setup, while another passkey holds one', async () => {
  await setupTest();

  await store.passkeyRows.create({ credentialID: 'cred-desk', label: 'Desk', hasLockCopy: true });

  const added = await store.passkeyRows.create({ credentialID: 'cred-phone', label: 'Phone' });

  const rendered = render(
    <PasskeyCopyNotice
      added={{ passkeyID: added.passkeyID, credentialID: 'cred-phone', isPRFMissing: false }}
    />,
  );

  const alert = await rendered.findByRole('alert');

  const setup = rendered.getByRole('button', { name: 'Set up with 2 taps' });

  expect([alert.textContent, setup.textContent]).toStrictEqual([
    'The new passkey holds no copy of the vault lock key yet, so it cannot open a locked vault entry. It approves everything else.',
    'Set up with 2 taps',
  ]);
});

test('it says nothing about a new passkey with no copy while no passkey holds one', async () => {
  await setupTest();

  await store.passkeyRows.create({ credentialID: 'cred-desk', label: 'Desk' });

  const added = await store.passkeyRows.create({ credentialID: 'cred-phone', label: 'Phone' });

  // the list beside the notice reads the same passkeys, so its rows show that the read has landed
  const rendered = render(
    <>
      <PasskeyList />
      <PasskeyCopyNotice
        added={{ passkeyID: added.passkeyID, credentialID: 'cred-phone', isPRFMissing: false }}
      />
    </>,
  );

  await rendered.findByRole('listitem', { name: 'Phone' });

  expect(rendered.queryAllByRole('alert')).toStrictEqual([]);
});

test('it says nothing about a new passkey that holds a copy', async () => {
  await setupTest();

  await store.passkeyRows.create({ credentialID: 'cred-desk', label: 'Desk', hasLockCopy: true });

  const added = await store.passkeyRows.create({
    credentialID: 'cred-phone',
    label: 'Phone',
    hasLockCopy: true,
  });

  // the list beside the notice reads the same passkeys, so its rows show that the read has landed
  const rendered = render(
    <>
      <PasskeyList />
      <PasskeyCopyNotice
        added={{ passkeyID: added.passkeyID, credentialID: 'cred-phone', isPRFMissing: false }}
      />
    </>,
  );

  await rendered.findByRole('listitem', { name: 'Phone' });

  expect(rendered.queryAllByRole('alert')).toStrictEqual([]);
});

test('it says that a new passkey with no PRF output can never open a locked entry, and offers no setup', async () => {
  await setupTest();

  await store.passkeyRows.create({ credentialID: 'cred-desk', label: 'Desk', hasLockCopy: true });

  const added = await store.passkeyRows.create({ credentialID: 'cred-phone', label: 'Phone' });

  const rendered = render(
    <PasskeyCopyNotice
      added={{ passkeyID: added.passkeyID, credentialID: 'cred-phone', isPRFMissing: true }}
    />,
  );

  const alert = await rendered.findByRole('alert');

  expect([alert.textContent, rendered.queryByRole('button')]).toStrictEqual([
    'The new passkey returned no PRF output, so it can never open a locked vault entry. It approves everything else. Open locked entries with a passkey that holds a copy of the vault lock key.',
    null,
  ]);
});
