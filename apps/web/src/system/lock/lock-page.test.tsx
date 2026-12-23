import { expect, test } from 'bun:test';
import { waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { buildStubLock } from '../test-utils/build-stub-lock.ts';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { render } from '../test-utils/render.tsx';
import { LockPage } from './lock-page.tsx';

function setupTest(afterMinutes: number | null) {
  const stub = buildStubNixie({
    'devices.set-auto-lock': null,
    'devices.read-lock': {
      isLocked: false,
      lockNumber: 1,
      afterMinutes,
      locksAtMs: null,
      nowMs: 0,
    },
  });

  const lock = buildStubLock();
  const rendered = render(<LockPage />, { nixie: stub.nixie, lock: lock.lock });

  return { stub, lock, rendered, user: userEvent.setup() };
}

test('it sets after how many minutes the browser locks itself', async () => {
  const ctx = setupTest(null);

  const minutes = await ctx.rendered.findByRole('spinbutton', { name: /Minutes without a touch/u });

  await ctx.user.clear(minutes);
  await ctx.user.type(minutes, '25');
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Save' }));

  await waitFor(() => {
    expect(ctx.lock.counts.checks).toBe(1);
  });

  expect(ctx.stub.calls).toContainEqual({
    operation: 'devices.set-auto-lock',
    input: { afterMinutes: 25 },
    clientActionID: expect.any(String),
  });
});

test('it turns the automatic lock off', async () => {
  const ctx = setupTest(5);

  await ctx.rendered.findByText('It locks once nobody has touched it for 5 minutes.');
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Never lock by itself' }));

  await waitFor(() => {
    expect(ctx.lock.counts.checks).toBe(1);
  });

  expect(ctx.stub.calls).toContainEqual({
    operation: 'devices.set-auto-lock',
    input: { afterMinutes: null },
    clientActionID: expect.any(String),
  });
});
