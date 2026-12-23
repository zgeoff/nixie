import { expect, test } from 'bun:test';
import { waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { buildStubLock } from '../test-utils/build-stub-lock.ts';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { render } from '../test-utils/render.tsx';
import { LockNow } from './lock-now.tsx';

test('it locks at once when the lock ends nothing', async () => {
  const user = userEvent.setup();
  const stub = buildStubNixie({});
  const lock = buildStubLock();
  const rendered = render(<LockNow className="" />, { nixie: stub.nixie, lock: lock.lock });

  await user.click(rendered.getByRole('button', { name: 'Lock now' }));

  await waitFor(() => {
    expect(lock.counts.presses).toBe(1);
  });

  expect(rendered.queryByRole('dialog')).toBeNull();
});

test('it asks first when the lock would end something, and locks once you say so', async () => {
  const user = userEvent.setup();
  const stub = buildStubNixie({ 'kernel.actors': [] });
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

  await user.click(rendered.getByRole('button', { name: 'Lock now' }));

  const dialog = await rendered.findByRole('dialog', { name: 'Lock this browser' });

  const before = lock.counts.presses;

  expect(dialog).toHaveTextContent('Your call ends, with 0 others on it.');

  await user.click(rendered.getByRole('button', { name: 'Lock it anyway' }));

  expect([before, lock.counts.presses]).toStrictEqual([0, 1]);
});

test('it locks nothing when you keep the browser open', async () => {
  const user = userEvent.setup();
  const stub = buildStubNixie({});
  const lock = buildStubLock();

  const rendered = render(<LockNow className="" />, {
    nixie: stub.nixie,
    lock: lock.lock,
    modules: [{ name: 'calls', describeLock: () => Promise.resolve('Your call ends.') }],
  });

  await user.click(rendered.getByRole('button', { name: 'Lock now' }));

  const keep = await rendered.findByRole('button', { name: 'Keep it open' });

  await user.click(keep);

  await waitFor(() => {
    expect(rendered.queryByRole('dialog')).toBeNull();
  });

  expect(lock.counts.presses).toBe(0);
});
