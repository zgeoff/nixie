import { expect, test } from 'bun:test';
import { waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { store } from '../mocks/store';
import { createDeviceSession } from '../test-utils/create-device-session';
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

test('it lists each place with its kind, key, level, name, who added it and when a call last used it', async () => {
  await setupTest();

  await store.places.create({
    key: 'library.example.org',
    kind: 'site',
    trust: 'read',
    name: 'Library',
    addedBy: 'card',
    lastUsedAt: new Date('2026-11-20T10:00:00Z'),
  });

  const rendered = renderRoute('/places');

  const entry = await rendered.findByRole('listitem', { name: 'library.example.org' });

  expect({
    text: entry.textContent,
    level: within(entry).getByRole<HTMLSelectElement>('combobox', {
      name: 'Level of library.example.org',
    }).value,
    name: within(entry).getByRole<HTMLInputElement>('textbox', {
      name: 'Name of library.example.org',
    }).value,
  }).toStrictEqual({
    text: expect.toInclude('website'),
    level: 'read',
    name: 'Library',
  });

  expect(entry.textContent).toInclude('Added by an approval card · last used 2026-11-20');
});

test('it lists the widest level first', async () => {
  await setupTest();

  await store.places.create({ key: 'blocked.example.org', trust: 'blocked' });
  await store.places.create({ key: 'acts.example.org', trust: 'act' });
  await store.places.create({ key: 'known.example.org', trust: 'known' });

  const rendered = renderRoute('/places');

  const list = await rendered.findByRole('list', { name: 'Places' });

  const keys = within(list)
    .getAllByRole('listitem')
    .map((item) => item.getAttribute('aria-label'));

  expect(keys).toStrictEqual(['acts.example.org', 'known.example.org', 'blocked.example.org']);
});

test('it says that nixie holds no places when the directory is empty', async () => {
  await setupTest();

  const rendered = renderRoute('/places');

  const empty = await rendered.findByText('nixie holds no places yet.');

  expect(empty).toBeTruthy();
});

test('it adds a place at read with a name, which the list then shows', async () => {
  const ctx = await setupTest();

  const rendered = renderRoute('/places');

  await rendered.findByRole('form', { name: 'Add a place' });

  const add = rendered.getByRole('button', { name: 'Add place' });

  await waitFor(() => {
    expect(add).toBeEnabled();
  });

  await ctx.user.type(rendered.getByRole('textbox', { name: 'Place' }), 'Library.Example.org');
  await ctx.user.selectOptions(rendered.getByRole('combobox', { name: 'Level' }), 'read');
  await ctx.user.type(rendered.getByRole('textbox', { name: 'Name' }), 'Library');
  await ctx.user.click(add);

  const entry = await rendered.findByRole('listitem', { name: 'library.example.org' });

  expect({
    stored: store.places.all().map((place) => [place.key, place.trust, place.name]),
    level: within(entry).getByRole<HTMLSelectElement>('combobox', {
      name: 'Level of library.example.org',
    }).value,
  }).toStrictEqual({ stored: [['library.example.org', 'read', 'Library']], level: 'read' });
});

test('it refuses text that names no place and keeps the form text', async () => {
  const ctx = await setupTest();

  const rendered = renderRoute('/places');

  await rendered.findByRole('form', { name: 'Add a place' });

  await waitFor(() => {
    expect(rendered.getByRole('button', { name: 'Add place' })).toBeEnabled();
  });

  await ctx.user.type(rendered.getByRole('textbox', { name: 'Place' }), 'not a place');
  await ctx.user.click(rendered.getByRole('button', { name: 'Add place' }));

  const alert = await rendered.findByRole('alert');

  expect({ alert: alert.textContent, stored: store.places.all() }).toStrictEqual({
    alert: expect.toInclude('names no website'),
    stored: [],
  });
});

test('it lowers a place to blocked with no passkey', async () => {
  const ctx = await setupTest();

  await store.places.create({ key: 'example.org', trust: 'act' });

  const rendered = renderRoute('/places');

  const level = await rendered.findByRole('combobox', { name: 'Level of example.org' });

  await waitFor(() => {
    expect(level).toBeEnabled();
  });

  await ctx.user.selectOptions(level, 'blocked');

  await waitFor(() => {
    expect(store.places.all().map((place) => place.trust)).toStrictEqual(['blocked']);
  });

  expect(store.passkeyChecks.all()).toStrictEqual([]);
});

test('it renames a place when the name field loses focus', async () => {
  const ctx = await setupTest();

  await store.places.create({ key: 'example.org', trust: 'known' });

  const rendered = renderRoute('/places');

  const name = await rendered.findByRole('textbox', { name: 'Name of example.org' });

  await waitFor(() => {
    expect(name).toBeEnabled();
  });

  await ctx.user.type(name, 'Example');
  await ctx.user.tab();

  await waitFor(() => {
    expect(store.places.all().map((place) => place.name)).toStrictEqual(['Example']);
  });
});

test('it removes a place', async () => {
  const ctx = await setupTest();

  await store.places.create({ key: 'example.org', trust: 'known' });

  const rendered = renderRoute('/places');

  const remove = await rendered.findByRole('button', { name: 'Remove example.org' });

  await waitFor(() => {
    expect(remove).toBeEnabled();
  });

  await ctx.user.click(remove);

  await waitFor(() => {
    expect(rendered.queryByRole('listitem', { name: 'example.org' })).toBeNull();
  });

  expect(store.places.all()).toStrictEqual([]);
});

test('it raises a place to act when the passkey window is open, with no prompt', async () => {
  const ctx = await setupTest();

  await ctx.openPasskeyWindow();
  await store.places.create({ key: 'example.org', trust: 'known' });

  const rendered = renderRoute('/places');

  const level = await rendered.findByRole('combobox', { name: 'Level of example.org' });

  await waitFor(() => {
    expect(level).toBeEnabled();
  });

  await ctx.user.selectOptions(level, 'act');

  await waitFor(() => {
    expect(store.places.all().map((place) => place.trust)).toStrictEqual(['act']);
  });
});

test('it keeps the level and says so when the passkey prompt for a raise to act fails', async () => {
  const ctx = await setupTest();

  await ctx.registerPasskey();
  await store.places.create({ key: 'example.org', trust: 'known' });

  const rendered = renderRoute('/places');

  const level = await rendered.findByRole('combobox', { name: 'Level of example.org' });

  await waitFor(() => {
    expect(level).toBeEnabled();
  });

  await ctx.user.selectOptions(level, 'act');

  const alert = await rendered.findByRole('alert');

  expect({
    alert: alert.textContent,
    trusts: store.places.all().map((place) => place.trust),
  }).toStrictEqual({
    alert: expect.toInclude('nothing changed'),
    trusts: ['known'],
  });
});

test('it asks for the passkey before it unblocks or removes a blocked place, and changes nothing without one', async () => {
  const ctx = await setupTest();

  await ctx.registerPasskey();
  await store.places.create({ key: 'example.org', trust: 'blocked' });

  const rendered = renderRoute('/places');

  const remove = await rendered.findByRole('button', { name: 'Remove example.org' });

  await waitFor(() => {
    expect(remove).toBeEnabled();
  });

  await ctx.user.click(remove);

  const alert = await rendered.findByRole('alert');

  expect({
    alert: alert.textContent,
    trusts: store.places.all().map((place) => place.trust),
  }).toStrictEqual({
    alert: expect.toInclude('nothing changed'),
    trusts: ['blocked'],
  });
});

test('it shows no controls for one of your own addresses', async () => {
  await setupTest();

  await store.places.create({ key: 'me@example.org', kind: 'address', trust: 'self' });

  const rendered = renderRoute('/places');

  const entry = await rendered.findByRole('listitem', { name: 'me@example.org' });

  expect({
    text: entry.textContent,
    controls: within(entry).queryAllByRole('combobox').length,
  }).toStrictEqual({ text: expect.toInclude('Your own'), controls: 0 });
});
