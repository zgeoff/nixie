import { expect, test } from 'bun:test';
import { waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse, http } from 'msw';
import { createDeviceSession } from '../test-utils/create-device-session';
import { deviceStore } from '../test-utils/mocks/device-store';
import { server } from '../test-utils/mocks/server';
import { store } from '../test-utils/mocks/store';
import { render } from '../test-utils/render';
import { AddDevicePage } from './add-device-page';

test('it lets the user cancel before removing another screen and never offers to remove this browser', async () => {
  const user = userEvent.setup();

  const current = await createDeviceSession();
  const other = await store.sessions.create({ deviceName: 'Hall display' });

  await deviceStore.screenSessions.create({ sessionID: other.sessionID });

  const rendered = render(<AddDevicePage />);

  await rendered.findByText(current.deviceName);

  expect(rendered.getByText('This browser')).toBeVisible();
  expect(rendered.getAllByRole('button', { name: /^Remove /u })).toHaveLength(1);

  await user.click(rendered.getByRole('button', { name: 'Remove Hall display' }));

  expect(rendered.getByText(/saved layouts/u)).toBeVisible();

  await user.click(rendered.getByRole('button', { name: 'Cancel' }));

  expect(rendered.getByText('Hall display')).toBeVisible();

  await user.click(rendered.getByRole('button', { name: 'Remove Hall display' }));
  await user.click(rendered.getByRole('button', { name: 'Confirm removal' }));

  await waitFor(() => {
    expect(rendered.queryByText('Hall display')).toBeNull();
  });

  expect(rendered.getByText(current.deviceName)).toBeVisible();
});

test('it keeps the device listed for a retry when removal fails', async () => {
  const user = userEvent.setup();

  await createDeviceSession();

  await store.sessions.create({ deviceName: 'Desk browser' });

  server.use(http.post('*/rpc/sessions/revoke', () => HttpResponse.error(), { once: true }));

  const rendered = render(<AddDevicePage />);

  const remove = await rendered.findByRole('button', { name: 'Remove Desk browser' });

  await user.click(remove);
  await user.click(rendered.getByRole('button', { name: 'Confirm removal' }));

  const alert = await rendered.findByRole('alert');

  expect(alert).toHaveTextContent('Could not remove Desk browser. Try again.');

  await user.click(rendered.getByRole('button', { name: 'Confirm removal' }));

  await waitFor(() => {
    expect(rendered.queryByText('Desk browser')).toBeNull();
  });
});

test('it distinguishes screens with the same name by their short IDs', async () => {
  await createDeviceSession();

  await store.sessions.create({ deviceName: 'Shelf', deviceID: 's3bd17g08q' });
  await store.sessions.create({ deviceName: 'Shelf', deviceID: 'z2mw10tk46' });

  const rendered = render(<AddDevicePage />);

  await rendered.findByRole('button', { name: 'Remove Shelf (s3bd17g08q)' });

  expect(rendered.getByRole('button', { name: 'Remove Shelf (z2mw10tk46)' })).toBeVisible();
});

test.each([
  { name: '  Upper   shelf\t', label: 'Upper shelf (c2xksw59q1)' },
  { name: '  \t ', label: 'c2xksw59q1' },
  { name: '', label: 'c2xksw59q1' },
])('it identifies "$name" in both the list and the confirmation as $label', async (row) => {
  const user = userEvent.setup();

  await createDeviceSession();

  await store.sessions.create({ deviceName: 'Upper shelf', deviceID: 's3bd17g08q' });
  await store.sessions.create({ deviceName: row.name, deviceID: 'c2xksw59q1' });

  const rendered = render(<AddDevicePage />);

  const button = await rendered.findByRole('button', { name: `Remove ${row.label}` });

  expect(rendered.getByText(row.label)).toBeVisible();

  await user.click(button);

  expect(rendered.getByRole('group', { name: `Remove ${row.label}` })).toHaveTextContent(
    `Removing ${row.label} signs it out and deletes its saved layouts.`,
  );
});

test('it shows the code that the API issues for a device', async () => {
  const user = userEvent.setup();

  await createDeviceSession();

  const rendered = render(<AddDevicePage />);

  await user.click(rendered.getByRole('button', { name: 'Get a code' }));

  const code = await rendered.findByLabelText('Enrolment code');

  expect(code).toHaveTextContent(/\S+/u);
});
