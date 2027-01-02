import { expect, test } from 'bun:test';
import { waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { buildMockPasskey } from '../../system/test-utils/build-mock-passkey.ts';
import { buildStubLock } from '../../system/test-utils/build-stub-lock.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { reconnectBrowser } from '../../system/test-utils/reconnect-browser.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { render } from '../../system/test-utils/render.tsx';
import { AutoLock } from './auto-lock.tsx';
import { PasskeysPage } from './passkeys-page.tsx';

function setupTest() {
  const stub = buildStubNixie({
    'devices.set-auto-lock': null,
    'devices.list-passkeys': [buildMockPasskey()],
  });

  const lock = buildStubLock();

  return {
    stub,
    lock,
    user: userEvent.setup(),
    show: () => render(<AutoLock />, { nixie: stub.nixie, lock: lock.lock }),
  };
}

test('it sets after how many minutes the browser locks itself', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('devices.read-lock', {
    isLocked: false,
    lockNumber: 1,
    afterMinutes: null,
    locksAtMs: null,
    nowMs: 0,
  });

  const rendered = ctx.show();

  const minutes = await rendered.findByRole('spinbutton', { name: /Minutes of inactivity/u });

  await ctx.user.clear(minutes);
  await ctx.user.type(minutes, '25');
  await ctx.user.click(rendered.getByRole('button', { name: 'Save' }));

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
  const ctx = setupTest();

  ctx.stub.updateValue('devices.read-lock', {
    isLocked: false,
    lockNumber: 1,
    afterMinutes: 5,
    locksAtMs: null,
    nowMs: 0,
  });

  const rendered = ctx.show();

  await rendered.findByText('It locks once nobody has touched it for 5 minutes.');
  await ctx.user.click(rendered.getByRole('button', { name: 'Never lock by itself' }));

  await waitFor(() => {
    expect(ctx.lock.counts.checks).toBe(1);
  });

  expect(ctx.stub.calls).toContainEqual({
    operation: 'devices.set-auto-lock',
    input: { afterMinutes: null },
    clientActionID: expect.any(String),
  });
});

test('it still shows a time that is set once you have no passkey left', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('devices.list-passkeys', []);

  ctx.stub.updateValue('devices.read-lock', {
    isLocked: false,
    lockNumber: 1,
    afterMinutes: 5,
    locksAtMs: null,
    nowMs: 0,
  });

  const rendered = ctx.show();

  await expect(
    rendered.findByText('It locks once nobody has touched it for 5 minutes.'),
  ).resolves.toBeInTheDocument();

  expect(rendered.getByRole('alert')).toHaveTextContent('Add a passkey before this browser locks.');
});

test.each([
  [5, null],
  [25, 25],
])('it starts the field at %d minutes when the time set is %p', async (shown, afterMinutes) => {
  const ctx = setupTest();

  ctx.stub.updateValue('devices.read-lock', {
    isLocked: false,
    lockNumber: 1,
    afterMinutes,
    locksAtMs: null,
    nowMs: 0,
  });

  const rendered = ctx.show();

  await expect(
    rendered.findByRole('spinbutton', { name: /Minutes of inactivity/u }),
  ).resolves.toHaveValue(shown);
});

test('it keeps the minutes you typed when it can no longer read the setting', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('devices.read-lock', {
    isLocked: false,
    lockNumber: 1,
    afterMinutes: null,
    locksAtMs: null,
    nowMs: 0,
  });

  const rendered = ctx.show();

  const minutes = await rendered.findByRole('spinbutton', { name: /Minutes of inactivity/u });

  await ctx.user.clear(minutes);
  await ctx.user.type(minutes, '25');

  ctx.stub.updateResult('devices.read-lock', {
    kind: 'unreachable',
    operation: 'devices.read-lock',
  });

  globalThis.dispatchEvent(new Event('visibilitychange'));

  await rendered.findByText('The setting did not load.', { exact: false });

  expect(rendered.queryByDisplayValue('25')).toBeInTheDocument();
});

test('it says nothing of when the browser locks once the setting fails to load after a change', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('devices.read-lock', {
    isLocked: false,
    lockNumber: 1,
    afterMinutes: 5,
    locksAtMs: null,
    nowMs: 0,
  });

  const rendered = ctx.show();

  const off = await rendered.findByRole('button', { name: 'Never lock by itself' });

  ctx.stub.updateResult('devices.read-lock', {
    kind: 'unreachable',
    operation: 'devices.read-lock',
  });

  await ctx.user.click(off);
  await rendered.findByText('The setting did not load.', { exact: false });

  expect(rendered.queryByText(/^It locks once/u)).toBeNull();
});

test('it offers another read when the lock setting fails to load', async () => {
  const ctx = setupTest();
  const rendered = ctx.show();

  await rendered.findByRole('alert');

  ctx.stub.updateValue('devices.read-lock', {
    isLocked: false,
    lockNumber: 1,
    afterMinutes: 5,
    locksAtMs: null,
    nowMs: 0,
  });

  await ctx.user.click(rendered.getByRole('button', { name: 'Try again' }));

  await expect(rendered.findByRole('spinbutton')).resolves.toHaveValue(5);
});

test('it enables Save only for a valid change to the current delay', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('devices.read-lock', {
    isLocked: false,
    lockNumber: 1,
    afterMinutes: 5,
    locksAtMs: null,
    nowMs: 0,
  });

  const rendered = ctx.show();

  const minutes = await rendered.findByRole('spinbutton');

  const save = rendered.getByRole('button', { name: 'Save' });

  expect(save).toBeDisabled();

  await ctx.user.clear(minutes);
  await ctx.user.type(minutes, '1441');

  expect(save).toBeDisabled();

  await ctx.user.clear(minutes);
  await ctx.user.type(minutes, '1440');

  expect(save).toBeEnabled();
});

test('it explains how to enable auto-lock on Passkeys without linking back to the open page', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('devices.list-passkeys', []);

  ctx.stub.updateValue('devices.read-lock', {
    isLocked: false,
    lockNumber: 1,
    afterMinutes: null,
    locksAtMs: null,
    nowMs: 0,
  });

  const page = renderWithRouter(<PasskeysPage />, { nixie: ctx.stub.nixie, lock: ctx.lock.lock });

  await page.findByText('Add a passkey to turn on auto-lock.');

  expect(page.queryByRole('link', { name: 'Passkeys' })).toBeNull();
});

test('it still warns that you have no passkey when it cannot check again, and offers another check', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('devices.list-passkeys', []);

  ctx.stub.updateValue('devices.read-lock', {
    isLocked: false,
    lockNumber: 1,
    afterMinutes: 5,
    locksAtMs: null,
    nowMs: 0,
  });

  const rendered = ctx.show();

  await rendered.findByText(/^Add a passkey before this browser locks\./u);

  ctx.stub.updateResult('devices.list-passkeys', {
    kind: 'unreachable',
    operation: 'devices.list-passkeys',
  });

  reconnectBrowser();

  await rendered.findByText(/^Couldn’t check passkeys\./u);

  expect(rendered.getByText(/^Add a passkey before this browser locks\./u)).toBeVisible();

  ctx.stub.updateValue('devices.list-passkeys', [buildMockPasskey()]);

  await ctx.user.click(rendered.getByRole('button', { name: 'Try again' }));

  await waitFor(() => {
    expect(rendered.queryByRole('alert')).toBeNull();
  });
});
