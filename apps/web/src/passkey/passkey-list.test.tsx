import { expect, test } from 'bun:test';
import { screen } from '@testing-library/react';
import { createDeviceSession } from '../test-utils/create-device-session';
import { store } from '../test-utils/mocks/store';
import { render } from '../test-utils/render';
import { PasskeyList } from './passkey-list';

test.each([
  { label: 'Desk key', text: 'Holds a copy of the vault lock key' },
  { label: 'Phone key', text: 'Holds no copy of the vault lock key' },
])(
  'it says "$text" for the live passkey $label when one listed passkey holds a copy',
  async (row) => {
    await createDeviceSession();

    await store.passkeyRows.create({ label: 'Desk key', hasLockCopy: true });
    await store.passkeyRows.create({ label: 'Phone key', hasLockCopy: false });

    render(<PasskeyList />);

    const item = await screen.findByRole('listitem', { name: row.label });

    expect(item.textContent).toContain(row.text);
  },
);

test('it says nothing about the vault lock key when no listed passkey holds a copy', async () => {
  await createDeviceSession();

  await store.passkeyRows.create({ label: 'Desk key', hasLockCopy: false });

  render(<PasskeyList />);

  const item = await screen.findByRole('listitem', { name: 'Desk key' });

  expect(item.textContent).not.toContain('vault');
});

test('it says nothing about the vault lock key for a revoked passkey', async () => {
  await createDeviceSession();

  await store.passkeyRows.create({ label: 'Desk key', hasLockCopy: true });

  await store.passkeyRows.create({
    label: 'Old key',
    hasLockCopy: false,
    revokedAt: new Date('2026-03-04T00:00:00Z'),
  });

  render(<PasskeyList />);

  const item = await screen.findByRole('listitem', { name: 'Old key' });

  expect(item.textContent).not.toContain('vault');
});
