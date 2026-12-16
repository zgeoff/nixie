import { expect, test } from 'bun:test';
import { waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createDeviceSession } from '../test-utils/create-device-session';
import { connectionStore } from '../test-utils/mocks/connection-store';
import { store } from '../test-utils/mocks/store';
import { registerStubPasskeyPrompt } from '../test-utils/register-stub-passkey-prompt';
import { renderRoute } from '../test-utils/render-route';

async function setupTest() {
  const session = await createDeviceSession();

  await connectionStore.consents.create({
    state: 'state-1',
    sessionID: session.sessionID,
    connection: null,
  });

  globalThis.location.hash = '#state=state-1&code=code-1';

  return { user: userEvent.setup() };
}

test('it asks for a tap, finishes the sign-in with it, and takes the person to the new connection', async () => {
  const ctx = await setupTest();

  const prompt = registerStubPasskeyPrompt();

  await store.passkeyRows.create({});

  const rendered = renderRoute('/settings/connections/finish');

  const button = await rendered.findByRole('button', { name: 'Finish connecting' });

  await waitFor(() => {
    expect(button).toBeEnabled();
  });

  await ctx.user.click(button);

  await waitFor(() => {
    expect(connectionStore.connections.all()).toHaveLength(1);
  });

  expect({ taps: prompt.taps(), hash: globalThis.location.hash }).toStrictEqual({
    taps: 1,
    hash: '',
  });
});

test('it asks no tap when the passkey window is open', async () => {
  const ctx = await setupTest();

  const prompt = registerStubPasskeyPrompt();

  await store.passkeyRows.create({});

  await store.passkeyChecks.create({
    challenge: 'earlier',
    choice: 'approve',
    credentialID: 'credential',
    proposalID: 'earlier',
  });

  const rendered = renderRoute('/settings/connections/finish');

  const button = await rendered.findByRole('button', { name: 'Finish connecting' });

  await waitFor(() => {
    expect(button).toBeEnabled();
  });

  await ctx.user.click(button);

  await waitFor(() => {
    expect(connectionStore.connections.all()).toHaveLength(1);
  });

  expect(prompt.taps()).toBe(0);
});

test('it says no passkey is set up, and keeps the consent, when the host has none', async () => {
  const ctx = await setupTest();

  registerStubPasskeyPrompt();

  const rendered = renderRoute('/settings/connections/finish');

  const button = await rendered.findByRole('button', { name: 'Finish connecting' });

  await waitFor(() => {
    expect(button).toBeEnabled();
  });

  await ctx.user.click(button);

  const alert = await rendered.findByRole('alert');

  expect({
    alert: alert.textContent,
    consents: connectionStore.consents.all().length,
  }).toStrictEqual({
    alert: expect.toInclude('No passkey is set up'),
    consents: 1,
  });
});

test('it says no sign-in waits when the address holds no state', async () => {
  await createDeviceSession();

  globalThis.location.hash = '';

  const rendered = renderRoute('/settings/connections/finish');

  const heading = await rendered.findByText('No sign-in is waiting');

  expect(heading).toBeDefined();
});
