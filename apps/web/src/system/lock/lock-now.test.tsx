import { expect, onTestFinished, test } from 'bun:test';
import { onlineManager } from '@tanstack/react-query';
import { waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { buildMockPasskey } from '../test-utils/build-mock-passkey.ts';
import { buildStubLock } from '../test-utils/build-stub-lock.ts';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { render } from '../test-utils/render.tsx';
import { LockNow } from './lock-now.tsx';

test('it locks at once when the lock ends nothing', async () => {
  const user = userEvent.setup();
  const stub = buildStubNixie({ 'devices.list-passkeys': [buildMockPasskey()] });
  const lock = buildStubLock();
  const rendered = render(<LockNow className="" />, { nixie: stub.nixie, lock: lock.lock });

  const lockNow = await rendered.findByRole('button', { name: 'Lock now' });

  await user.click(lockNow);

  await waitFor(() => {
    expect(lock.counts.presses).toBe(1);
  });

  expect(rendered.queryByRole('dialog')).toBeNull();
});

test('it asks first when the lock would end something, and locks once you say so', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'kernel.actors': [],
    'devices.list-passkeys': [buildMockPasskey()],
  });

  const lock = buildStubLock();

  const rendered = render(<LockNow className="" />, {
    nixie: stub.nixie,
    lock: lock.lock,
    modules: [
      {
        name: 'calls',
        describeLock: async (read) => {
          const actors = await read('kernel.actors', {});

          return `Your call ends, with ${String(actors.length)} others on it.`;
        },
      },
    ],
  });

  const lockNow = await rendered.findByRole('button', { name: 'Lock now' });

  await user.click(lockNow);

  const dialog = await rendered.findByRole('dialog', { name: 'Lock this browser' });

  const before = lock.counts.presses;

  expect(dialog).toHaveTextContent('Your call ends, with 0 others on it.');

  await user.click(rendered.getByRole('button', { name: 'Lock it anyway' }));

  expect([before, lock.counts.presses]).toStrictEqual([0, 1]);
});

test('it locks nothing when you keep the browser open', async () => {
  const user = userEvent.setup();
  const stub = buildStubNixie({ 'devices.list-passkeys': [buildMockPasskey()] });
  const lock = buildStubLock();

  const rendered = render(<LockNow className="" />, {
    nixie: stub.nixie,
    lock: lock.lock,
    modules: [{ name: 'calls', describeLock: () => Promise.resolve('Your call ends.') }],
  });

  const lockNow = await rendered.findByRole('button', { name: 'Lock now' });

  await user.click(lockNow);

  const keep = await rendered.findByRole('button', { name: 'Keep it open' });

  await user.click(keep);

  await waitFor(() => {
    expect(rendered.queryByRole('dialog')).toBeNull();
  });

  expect(lock.counts.presses).toBe(0);
});

test('it shows once nixie answers that you have a passkey, and not for one you removed', async () => {
  const stub = buildStubNixie({
    'devices.list-passkeys': [buildMockPasskey({ endedAtMs: 1_800_000_000_000 })],
  });

  const rendered = render(<LockNow className="" />, { nixie: stub.nixie });

  await waitFor(() => {
    expect(stub.calls).toHaveLength(1);
  });

  const before = rendered.queryByRole('button', { name: 'Lock now' });

  stub.updateValue('devices.list-passkeys', [buildMockPasskey()]);
  rendered.unmount();

  const again = render(<LockNow className="" />, { nixie: stub.nixie });

  const button = await again.findByRole('button', { name: 'Lock now' });

  expect(before).toBeNull();
  expect(button).toBeInTheDocument();
});

test('it still offers the lock when the browser goes offline before the passkeys load', async () => {
  onTestFinished(() => {
    onlineManager.setOnline(true);
  });

  onlineManager.setOnline(false);

  const stub = buildStubNixie({ 'devices.list-passkeys': [] });
  const rendered = render(<LockNow className="" />, { nixie: stub.nixie });

  await expect(rendered.findByRole('button', { name: 'Lock now' })).resolves.toBeInTheDocument();

  expect(stub.calls).toStrictEqual([]);
});

test('it still offers the lock when the passkeys did not load', async () => {
  const stub = buildStubNixie({});
  const rendered = render(<LockNow className="" />, { nixie: stub.nixie });

  await expect(rendered.findByRole('button', { name: 'Lock now' })).resolves.toBeInTheDocument();
});
