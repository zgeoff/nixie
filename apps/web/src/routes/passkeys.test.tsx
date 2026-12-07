import { expect, test } from 'bun:test';
import { buildQueryUtils } from '@heynixie/contract';
import { buildBrowserClient } from '../client/build-browser-client';
import { store } from '../mocks/store';
import { createDeviceSession } from '../test-utils/create-device-session';
import { renderRoute } from '../test-utils/render-route';

test('it keeps the passkeys that the route read, with no second read when the page mounts', async () => {
  const queryUtils = buildQueryUtils(buildBrowserClient());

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
