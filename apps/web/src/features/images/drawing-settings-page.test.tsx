import { expect, test } from 'bun:test';
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRouter,
} from '@tanstack/react-router';
import { waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { imagesModule } from './images-module.tsx';

function setupTest() {
  const root = createRootRoute();

  const router = createRouter({
    history: createMemoryHistory({ initialEntries: ['/drawing-settings'] }),
    routeTree: root.addChildren([...(imagesModule.routes?.(root) ?? [])]),
  });

  return { router, ...buildStubNixie({}) };
}

test('it explains why drawing is unavailable when there are no providers', async () => {
  const ctx = setupTest();

  ctx.updateValue('images.read-settings', { defaultProfile: 'ink', profiles: {}, providers: [] });

  const rendered = render(<RouterProvider router={ctx.router} />, { nixie: ctx.nixie });

  const notice = await rendered.findByText(
    'You need a drawing provider in this installation of nixie.',
  );

  expect(notice).toBeVisible();
  expect(rendered.queryByRole('button', { name: 'Add model' })).toBeNull();
  expect(rendered.getByRole('link', { name: 'Images' })).toBeVisible();
});

test('it tells you how to use a disconnected default when another provider is connected', async () => {
  const ctx = setupTest();

  ctx.updateValue('images.read-settings', {
    defaultProfile: 'ink',
    profiles: {
      ink: { provider: 'pine', model: 'line' },
      wash: { provider: 'oak', model: 'wash' },
    },
    providers: [
      { id: 'pine', name: 'Pine', isConnected: false },
      { id: 'oak', name: 'Oak', isConnected: true },
    ],
  });

  const rendered = render(<RouterProvider router={ctx.router} />, { nixie: ctx.nixie });

  const form = await rendered.findByRole('form', { name: 'Profile ink' });

  const profile = within(form);

  expect(
    profile.getByText('Connect Pine to use your default, or star another model.'),
  ).toBeVisible();
});

test('it shows the unavailable provider until you choose a replacement', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();

  ctx.updateValue('images.read-settings', {
    defaultProfile: 'ink',
    profiles: { ink: { provider: 'pine', model: 'line' } },
    providers: [{ id: 'oak', name: 'Oak', isConnected: true }],
  });

  const rendered = render(<RouterProvider router={ctx.router} />, { nixie: ctx.nixie });

  const form = await rendered.findByRole('form', { name: 'Profile ink' });

  const profile = within(form);

  await user.click(profile.getByText('Edit settings'));

  expect(profile.getByLabelText('Provider')).toHaveDisplayValue('pine (unavailable)');
  expect(profile.getByRole('button', { name: 'Save' })).toBeDisabled();
});

test('it keeps the catalogue readable at the profile limit and disables both ways to add', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();

  ctx.updateValue('images.read-settings', {
    defaultProfile: 'ink-0',
    profiles: Object.fromEntries(
      Array.from({ length: 20 }, (_, index) => [
        `ink-${String(index)}`,
        { provider: 'pine', model: `line-${String(index)}` },
      ]),
    ),
    providers: [
      {
        id: 'pine',
        name: 'Pine',
        isConnected: false,
        models: [
          {
            model: 'wash',
            name: 'Wash',
            description: 'Paint with watercolours',
            generate: true,
            edit: false,
            maxReferences: 0,
            dollars: { '1024x1024': null, '1536x1024': null, '1024x1536': null },
          },
        ],
      },
    ],
  });

  const rendered = render(<RouterProvider router={ctx.router} />, { nixie: ctx.nixie });

  const add = await rendered.findByRole('button', { name: 'Add model' });

  await user.click(add);

  expect(rendered.getByRole('button', { name: 'Add' })).toBeDisabled();
  expect(rendered.getByRole('button', { name: 'Add a model manually' })).toBeDisabled();

  expect(
    rendered.getByText('Remove a model before adding another. You can keep up to 20.'),
  ).toBeVisible();
});

test('it makes the first manually added model the default when the list is empty', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();

  ctx.updateValue('images.read-settings', {
    defaultProfile: 'old',
    profiles: {},
    providers: [{ id: 'oak', name: 'Oak', isConnected: true }],
  });

  ctx.updateValue('images.change-settings', null);

  const rendered = render(<RouterProvider router={ctx.router} />, { nixie: ctx.nixie });

  const add = await rendered.findByRole('button', { name: 'Add model' });

  await user.click(add);
  await user.click(rendered.getByRole('button', { name: 'Add a model manually' }));

  const form = within(rendered.getByRole('form', { name: 'Profile' }));

  await user.type(form.getByLabelText('Profile name'), 'etch');
  await user.type(form.getByLabelText('Model'), 'fine-point');
  await user.keyboard('{Enter}');

  await waitFor(() => {
    expect(
      ctx.calls.find((call) => call.operation === 'images.change-settings')?.input,
    ).toStrictEqual({
      defaultProfile: 'etch',
      profiles: { etch: { provider: 'oak', model: 'fine-point' } },
    });
  });
});

test('it shows the prices by size after clearing the catalogue filters for an added model', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();

  ctx.updateValue('images.read-settings', {
    defaultProfile: 'wash',
    profiles: { wash: { provider: 'oak', model: 'water' } },
    providers: [
      {
        id: 'oak',
        name: 'Oak',
        isConnected: true,
        models: [
          {
            model: 'water',
            name: 'Wash',
            description: 'Mix colours',
            generate: true,
            edit: false,
            maxReferences: 0,
            dollars: { '1024x1024': 0.03, '1536x1024': 0.04, '1024x1536': 0.04 },
            resolutions: { '1K': 0.03, '2K': null },
            aspectRatios: ['1:1', '3:2'],
          },
        ],
      },
    ],
  });

  const rendered = render(<RouterProvider router={ctx.router} />, { nixie: ctx.nixie });

  const add = await rendered.findByRole('button', { name: 'Add model' });

  await user.click(add);
  await user.selectOptions(rendered.getByLabelText('Filter by capability'), 'Edit');
  await user.click(rendered.getByRole('button', { name: 'Clear search and filters' }));

  const catalogue = within(rendered.getByRole('list', { name: 'Model catalogue' }));

  await user.click(catalogue.getByText('Picture sizes'));

  expect(catalogue.getByText('1K for $0.03 · 2K price unknown')).toBeVisible();
  expect(catalogue.getByText('1:1 · 3:2')).toBeVisible();
  expect(catalogue.getByRole('button', { name: 'Added' })).toBeDisabled();
});

test('it lets you repair only the one profile with a missing provider', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();

  ctx.updateValue('images.read-settings', {
    defaultProfile: 'wash',
    profiles: {
      ink: { provider: 'pine', model: 'line' },
      wash: { provider: 'oak', model: 'wash' },
    },
    providers: [{ id: 'oak', name: 'Oak', isConnected: false }],
  });

  ctx.updateValue('images.change-settings', null);

  const rendered = render(<RouterProvider router={ctx.router} />, { nixie: ctx.nixie });

  const form = await rendered.findByRole('form', { name: 'Profile ink' });

  const profile = within(form);
  const other = within(rendered.getByRole('form', { name: 'Profile wash' }));

  await user.click(profile.getByText('Edit settings'));
  await user.selectOptions(profile.getByLabelText('Provider'), 'Oak');

  expect(profile.getByRole('button', { name: 'Remove' })).toBeEnabled();
  expect(other.getByRole('button', { name: 'Save' })).toBeDisabled();

  await user.click(profile.getByRole('button', { name: 'Save' }));

  await waitFor(() => {
    expect(
      ctx.calls.find((call) => call.operation === 'images.change-settings')?.input,
    ).toStrictEqual({
      profiles: {
        ink: { provider: 'oak', model: 'line' },
        wash: { provider: 'oak', model: 'wash' },
      },
    });
  });
});

test('it explains how to restore several missing providers and blocks changes to the whole list', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();

  ctx.updateValue('images.read-settings', {
    defaultProfile: 'wash',
    profiles: {
      ink: { provider: 'pine', model: 'line' },
      sketch: { provider: 'birch', model: 'shade' },
      wash: { provider: 'oak', model: 'wash' },
      chalk: { provider: 'elm', model: 'pastel' },
    },
    providers: [
      { id: 'oak', name: 'Oak', isConnected: false },
      { id: 'elm', name: 'Elm', isConnected: true },
    ],
  });

  const rendered = render(<RouterProvider router={ctx.router} />, { nixie: ctx.nixie });

  const form = await rendered.findByRole('form', { name: 'Profile ink' });

  const profile = within(form);
  const other = within(rendered.getByRole('form', { name: 'Profile chalk' }));

  await user.click(profile.getByText('Edit settings'));

  expect(
    rendered.getByText(
      'Restore pine and birch in this installation of nixie before changing models.',
    ),
  ).toBeVisible();

  expect(profile.getByRole('button', { name: 'Remove' })).toBeDisabled();
  expect(profile.getByLabelText('Provider')).toBeDisabled();
  expect(other.getByRole('button', { name: 'Make it the default' })).toBeDisabled();
  expect(rendered.queryByText(/star another model/iu)).toBeNull();
  expect(rendered.getByRole('button', { name: 'Add model' })).toBeDisabled();
});
