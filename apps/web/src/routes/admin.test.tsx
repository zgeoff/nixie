import { expect, test } from 'bun:test';
import { waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createDeviceSession } from '../test-utils/create-device-session';
import { adminStore } from '../test-utils/mocks/admin-store';
import { connectionStore } from '../test-utils/mocks/connection-store';
import { store } from '../test-utils/mocks/store';
import { renderRoute } from '../test-utils/render-route';

async function setupTest() {
  await createDeviceSession();

  return {
    user: userEvent.setup(),
    registerPasskey: async () => {
      await store.passkeyRows.create({});
    },
    openPasskeyWindow: async () => {
      await store.passkeyRows.create({});

      await store.passkeyChecks.create({
        challenge: 'earlier',
        choice: 'approve',
        credentialID: 'credential',
        proposalID: 'earlier',
      });
    },
  };
}

test('it shows the gateway, each plan login and the last good backup', async () => {
  await setupTest();

  adminStore.health.current = {
    gateway: {
      state: 'reachable',
      isLost: false,
      routes: [{ route: 'chat', provider: 'anthropic', isTripped: true }],
    },
    planLogins: {
      state: 'read',
      logins: [{ route: 'plan-a', status: 'needs_login', planType: 'plus' }],
    },
    backup: { state: 'on', lastGoodAt: new Date('2026-12-01T09:30:00Z') },
  };

  const rendered = renderRoute('/admin');

  const list = await rendered.findByText('Answering. At its limit: chat.');

  expect(list.closest('dl')?.textContent).toInclude('plan-a (plus): needs a new sign-in');
  expect(list.closest('dl')?.textContent).toInclude('Last good backup: 2026-12-01 09:30 UTC.');
});

test('it heads the plan logins with no provider name', async () => {
  await setupTest();

  adminStore.health.current = {
    gateway: { state: 'reachable', isLost: false, routes: [] },
    planLogins: { state: 'read', logins: [] },
    backup: { state: 'off' },
  };

  const rendered = renderRoute('/admin');

  const terms = await rendered.findAllByRole('term');

  expect(terms.map((term) => term.textContent)).toStrictEqual([
    'Model gateway',
    'Plan logins',
    'Backup',
  ]);
});

test('it links to the pages that correct state in place', async () => {
  await setupTest();

  const rendered = renderRoute('/admin');

  const links = await rendered.findByRole('heading', { name: 'Pages that correct state in place' });

  const section = links.closest('section');
  const found = section === null ? [] : within(section).getAllByRole('link');
  const pairs = found.map((link) => [link.textContent, link.getAttribute('href')]);

  expect(pairs).toStrictEqual([
    ['Spending', '/spend'],
    ['Proposals', '/proposals'],
    ['Mandates', '/mandates'],
  ]);
});

test('it stores a model key when the passkey window is open, and shows only its fingerprint', async () => {
  const ctx = await setupTest();

  await ctx.openPasskeyWindow();
  await adminStore.modelKeys.create({ name: 'work-key', profiles: ['chat', 'worker'] });

  const rendered = renderRoute('/admin');

  const input = await rendered.findByLabelText('New key for work-key');

  await waitFor(() => {
    expect(input).toBeEnabled();
  });

  await ctx.user.type(input, 'not-a-real-key-1');
  await ctx.user.click(rendered.getByRole('button', { name: 'Store key' }));
  await rendered.findByRole('status');

  const row = rendered.getByRole('listitem', { name: 'work-key' });

  expect({
    fingerprint: adminStore.modelKeys.all()[0]?.fingerprint,
    leaks: document.body.innerHTML.includes('not-a-real-key-1'),
    row: row.textContent,
  }).toStrictEqual({
    fingerprint: expect.toStartWith('fp'),
    leaks: false,
    row: expect.toInclude('Used by chat, worker'),
  });

  expect(input).toHaveValue('');
});

test('it keeps the stored key out of the mutation cache once the save ends', async () => {
  const ctx = await setupTest();

  await ctx.openPasskeyWindow();
  await adminStore.modelKeys.create({ name: 'work-key', profiles: ['chat'] });

  const rendered = renderRoute('/admin');

  const input = await rendered.findByLabelText('New key for work-key');

  await waitFor(() => {
    expect(input).toBeEnabled();
  });

  await ctx.user.type(input, 'not-a-real-key-1');
  await ctx.user.click(rendered.getByRole('button', { name: 'Store key' }));
  await rendered.findByRole('status');

  const cached = rendered.queryClient
    .getMutationCache()
    .getAll()
    .map((mutation) => mutation.state);

  expect(JSON.stringify(cached)).not.toInclude('not-a-real-key-1');
});

test('it stores no key and says so when the passkey prompt fails', async () => {
  const ctx = await setupTest();

  await ctx.registerPasskey();
  await adminStore.modelKeys.create({ name: 'work-key', profiles: ['chat'] });

  const rendered = renderRoute('/admin');

  const input = await rendered.findByLabelText('New key for work-key');

  await waitFor(() => {
    expect(input).toBeEnabled();
  });

  await ctx.user.type(input, 'not-a-real-key-1');
  await ctx.user.click(rendered.getByRole('button', { name: 'Store key' }));

  const alert = await rendered.findByRole('alert');

  expect({
    alert: alert.textContent,
    fingerprint: adminStore.modelKeys.all()[0]?.fingerprint,
  }).toStrictEqual({ alert: expect.toInclude('nothing changed'), fingerprint: null });
});

test('it turns a connection off with no passkey registered and no window open', async () => {
  const ctx = await setupTest();

  await connectionStore.connections.create({ connection: 'k3x9m2p7qa', label: 'Work' });

  const rendered = renderRoute('/admin');

  const off = await rendered.findByRole('button', { name: 'Turn off Work' });

  await waitFor(() => {
    expect(off).toBeEnabled();
  });

  await ctx.user.click(off);
  await rendered.findByRole('button', { name: 'Turn on Work' });

  expect(connectionStore.connections.all().map((connection) => connection.status)).toStrictEqual([
    'disconnected',
  ]);
});

test('it turns a connection on when the passkey window is open', async () => {
  const ctx = await setupTest();

  await ctx.openPasskeyWindow();

  await connectionStore.connections.create({
    connection: 'k3x9m2p7qa',
    label: 'Work',
    status: 'disconnected',
  });

  const rendered = renderRoute('/admin');

  const on = await rendered.findByRole('button', { name: 'Turn on Work' });

  await waitFor(() => {
    expect(on).toBeEnabled();
  });

  await ctx.user.click(on);
  await rendered.findByRole('button', { name: 'Turn off Work' });

  expect(connectionStore.connections.all().map((connection) => connection.status)).toStrictEqual([
    'active',
  ]);
});

test('it keeps a connection off and says so when the passkey prompt for turning it on fails', async () => {
  const ctx = await setupTest();

  await ctx.registerPasskey();

  await connectionStore.connections.create({
    connection: 'k3x9m2p7qa',
    label: 'Work',
    status: 'disconnected',
  });

  const rendered = renderRoute('/admin');

  const on = await rendered.findByRole('button', { name: 'Turn on Work' });

  await waitFor(() => {
    expect(on).toBeEnabled();
  });

  await ctx.user.click(on);

  const alert = await rendered.findByRole('alert');

  expect({
    alert: alert.textContent,
    statuses: connectionStore.connections.all().map((connection) => connection.status),
  }).toStrictEqual({ alert: expect.toInclude('nothing changed'), statuses: ['disconnected'] });
});

test('it gives a forgotten connection no switch', async () => {
  await setupTest();

  await connectionStore.connections.create({ label: null, status: 'forgotten' });

  const rendered = renderRoute('/admin');

  await rendered.findByText('No account is connected.');

  expect(rendered.queryByRole('button', { name: /Turn o/u })).toBeNull();
});
