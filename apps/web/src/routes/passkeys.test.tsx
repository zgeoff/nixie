import { expect, test } from 'bun:test';
import { buildQueryUtils } from '@heynixie/contract';
import { network } from '@heynixie/mock-server';
import { waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse, http } from 'msw';
import { buildBrowserClient } from '../client/build-browser-client';
import { createDeviceSession } from '../test-utils/create-device-session';
import { store } from '../test-utils/mocks/store';
import { registerStubPasskeyPrompt } from '../test-utils/register-stub-passkey-prompt';
import { renderRoute } from '../test-utils/render-route';
import { sendTestRequest } from '../test-utils/send-test-request';

test('it keeps the passkeys that the route read, with no second read when the page mounts', async () => {
  const queryUtils = buildQueryUtils(buildBrowserClient(sendTestRequest));

  await createDeviceSession();

  const rendered = renderRoute('/passkeys');

  await rendered.findByText('No passkey is set up yet.');

  const state = rendered.queryClient.getQueryState(queryUtils.passkeys.list.queryKey());

  expect({
    dataUpdateCount: state?.dataUpdateCount,
    fetchStatus: state?.fetchStatus,
  }).toStrictEqual({ dataUpdateCount: 1, fetchStatus: 'idle' });
});

test.each([
  {
    title: 'offers a new recovery code while a passkey holds a lock copy',
    hasLockCopy: true,
    count: 1,
  },
  {
    title: 'offers no recovery code while no passkey holds a lock copy',
    hasLockCopy: false,
    count: 0,
  },
])('it $title', async (row) => {
  await createDeviceSession();

  await store.passkeyRows.create({
    credentialID: 'cred-desk',
    label: 'Desk key',
    hasLockCopy: row.hasLockCopy,
  });

  const rendered = renderRoute('/passkeys');

  await rendered.findByRole('listitem', { name: 'Desk key' });

  const offers = rendered.queryAllByRole('button', { name: 'New recovery code' });

  expect(offers).toHaveLength(row.count);
});

test.each([
  {
    title: 'holds the last lock copy of the vault',
    deskHasLockCopy: true,
    phoneHasLockCopy: false,
  },
  {
    title: 'alone opens an entry that was locked for it, while another passkey holds a lock copy',
    deskHasLockCopy: false,
    phoneHasLockCopy: true,
  },
])(
  'it says how to get to a revoke that goes through when the vault refuses the revoke of a passkey that $title',
  async (row) => {
    await createDeviceSession();

    await store.passkeyRows.create({
      credentialID: 'cred-desk',
      label: 'Desk key',
      hasLockCopy: row.deskHasLockCopy,
    });

    await store.passkeyRows.create({
      credentialID: 'cred-phone',
      label: 'Phone key',
      hasLockCopy: row.phoneHasLockCopy,
    });

    registerStubPasskeyPrompt(['cred-desk']);

    network.use(
      http.post('https://nixie.test/rpc/passkeys/revoke', () =>
        HttpResponse.json(
          {
            json: {
              defined: true,
              code: 'PASSKEY_NEEDED',
              message: 'This passkey is needed',
            },
            meta: [],
          },
          { status: 409 },
        ),
      ),
    );

    const user = userEvent.setup();
    const rendered = renderRoute('/passkeys');

    const item = await rendered.findByRole('listitem', { name: 'Desk key' });

    const revoke = within(item).getByRole('button', { name: 'Revoke' });

    await waitFor(() => {
      expect(revoke).toBeEnabled();
    });

    await user.click(revoke);

    const alert = await rendered.findByRole('alert');

    expect(alert.textContent).toBe(
      'This passkey alone opens a locked vault entry, so it was not revoked. Unlock or forget each locked entry, then revoke this one. To keep an entry locked, unlock it with this passkey and lock it again, set another passkey up to open locked entries, then revoke this one.',
    );
  },
);
