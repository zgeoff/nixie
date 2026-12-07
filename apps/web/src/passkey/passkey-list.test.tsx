import { expect, test } from 'bun:test';
import { screen } from '@testing-library/react';
import { store } from '../mocks/store';
import { createDeviceSession } from '../test-utils/create-device-session';
import { render } from '../test-utils/render';
import { PasskeyList } from './passkey-list';

test.each([
  { hasLockCopy: true, text: 'Holds a copy of the vault lock key' },
  { hasLockCopy: false, text: 'Holds no copy of the vault lock key' },
])('it says "$text" for a live passkey whose lock copy flag is $hasLockCopy', async (row) => {
  await createDeviceSession();

  await store.passkeyRows.create({ label: 'Desk key', hasLockCopy: row.hasLockCopy });

  render(<PasskeyList />);

  const item = await screen.findByRole('listitem', { name: 'Desk key' });

  expect(item.textContent).toContain(row.text);
});

test('it says nothing about the vault lock for a revoked passkey', async () => {
  await createDeviceSession();

  await store.passkeyRows.create({
    label: 'Old key',
    hasLockCopy: false,
    revokedAt: new Date('2026-03-04T00:00:00Z'),
  });

  render(<PasskeyList />);

  const item = await screen.findByRole('listitem', { name: 'Old key' });

  expect(item.textContent).not.toContain('vault');
});
