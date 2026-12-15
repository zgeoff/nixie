import { expect, test } from 'bun:test';
import { useQueryClient } from '@tanstack/react-query';
import userEvent from '@testing-library/user-event';
import { HttpResponse, http } from 'msw';
import { createDeviceSession } from '../test-utils/create-device-session';
import { server } from '../test-utils/mocks/server';
import { store } from '../test-utils/mocks/store';
import { registerStubPasskeyPrompt } from '../test-utils/register-stub-passkey-prompt';
import { render } from '../test-utils/render';
import { seedMockLock } from '../test-utils/seed-mock-lock';
import { PasskeyCopyNotice } from './passkey-copy-notice';
import { PasskeyList } from './passkey-list';

async function setupTest() {
  await createDeviceSession();

  return {
    user: userEvent.setup(),

    // reads the list of passkeys again on a click, as the page does once an add ends
    ListReader: () => {
      const queryClient = useQueryClient();

      return (
        <button
          onClick={() => {
            void queryClient.invalidateQueries();
          }}
          type="button"
        >
          Read the list again
        </button>
      );
    },
  };
}

test('it says that the new passkey holds no copy and offers the setup when the add gave none and the list cannot be read', async () => {
  await setupTest();

  server.use(http.post('*/rpc/passkeys/list', () => HttpResponse.error()));

  const rendered = render(
    <PasskeyCopyNotice
      added={{
        passkeyID: 'passkey-phone',
        credentialID: 'cred-phone',
        isPRFMissing: false,
        isCopyMissing: true,
      }}
    />,
  );

  const alert = await rendered.findByRole('alert');

  const setup = rendered.getByRole('button', { name: 'Set up with 2 taps' });

  expect([alert.textContent, setup.textContent]).toStrictEqual([
    'The new passkey holds no copy of the vault lock key yet, so it cannot open a locked vault entry. It approves everything else.',
    'Set up with 2 taps',
  ]);
});

test('it stops saying that the new passkey holds no copy once the setup worked, while the list cannot be read', async () => {
  const ctx = await setupTest();

  await store.passkeyRows.create({ credentialID: 'cred-desk', label: 'Desk' });
  await store.passkeyRows.create({ credentialID: 'cred-phone', label: 'Phone' });

  // the stub prompt returns 32 bytes of 7 for the first credential that it lists
  await seedMockLock({
    salt: 'c2FsdC1vZi10aGUtdmF1bHQ',
    holders: [
      {
        credentialID: 'cred-desk',
        prfOutput: new Uint8Array(32).fill(7).toBase64({ alphabet: 'base64url' }),
      },
    ],
    recoveryCode: new Uint8Array(32).fill(21),
  });

  registerStubPasskeyPrompt(['cred-desk', 'cred-phone']);

  server.use(http.post('*/rpc/passkeys/list', () => HttpResponse.error()));

  const rendered = render(
    <PasskeyCopyNotice
      added={{
        passkeyID: 'passkey-phone',
        credentialID: 'cred-phone',
        isPRFMissing: false,
        isCopyMissing: true,
      }}
    />,
  );

  const setup = await rendered.findByRole('button', { name: 'Set up with 2 taps' });

  await ctx.user.click(setup);

  const status = await rendered.findByRole('status');

  expect([status.textContent, rendered.queryByRole('alert')]).toStrictEqual([
    'The new passkey now holds a copy of the vault lock key, so it opens locked entries.',
    null,
  ]);
});

test('it says that the new passkey holds no copy and offers the setup, while another passkey holds one', async () => {
  await setupTest();

  await store.passkeyRows.create({ credentialID: 'cred-desk', label: 'Desk', hasLockCopy: true });

  const added = await store.passkeyRows.create({ credentialID: 'cred-phone', label: 'Phone' });

  const rendered = render(
    <PasskeyCopyNotice
      added={{
        passkeyID: added.passkeyID,
        credentialID: 'cred-phone',
        isPRFMissing: false,
        isCopyMissing: false,
      }}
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
        added={{
          passkeyID: added.passkeyID,
          credentialID: 'cred-phone',
          isPRFMissing: false,
          isCopyMissing: false,
        }}
      />
    </>,
  );

  await rendered.findByRole('listitem', { name: 'Phone' });

  expect(rendered.queryAllByRole('alert')).toStrictEqual([]);
});

test('it removes the setup once the list shows that the new passkey holds a copy', async () => {
  const ctx = await setupTest();

  await store.passkeyRows.create({ credentialID: 'cred-desk', label: 'Desk', hasLockCopy: true });

  const added = await store.passkeyRows.create({
    credentialID: 'cred-phone',
    label: 'Phone',
    hasLockCopy: true,
  });

  server.use(http.post('*/rpc/passkeys/list', () => HttpResponse.error(), { once: true }));

  const rendered = render(
    <>
      <ctx.ListReader />
      <PasskeyList />
      <PasskeyCopyNotice
        added={{
          passkeyID: added.passkeyID,
          credentialID: 'cred-phone',
          isPRFMissing: false,
          isCopyMissing: true,
        }}
      />
    </>,
  );

  await rendered.findByRole('button', { name: 'Set up with 2 taps' });
  await ctx.user.click(rendered.getByRole('button', { name: 'Read the list again' }));
  await rendered.findByRole('listitem', { name: 'Phone' });

  expect([
    rendered.queryByRole('button', { name: 'Set up with 2 taps' }),
    rendered.queryAllByRole('alert'),
    rendered.queryByRole('status'),
  ]).toStrictEqual([null, [], null]);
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
        added={{
          passkeyID: added.passkeyID,
          credentialID: 'cred-phone',
          isPRFMissing: false,
          isCopyMissing: false,
        }}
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
      added={{
        passkeyID: added.passkeyID,
        credentialID: 'cred-phone',
        isPRFMissing: true,
        isCopyMissing: true,
      }}
    />,
  );

  const alert = await rendered.findByRole('alert');

  expect([alert.textContent, rendered.queryByRole('button')]).toStrictEqual([
    'The new passkey returned no PRF output, so it can never open a locked vault entry. It approves everything else. Open locked entries with a passkey that holds a copy of the vault lock key.',
    null,
  ]);
});
