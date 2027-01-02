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

  const notice = await rendered.findByText('This installation of nixie has no drawing provider.');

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

  const row = await rendered.findByRole('listitem', { name: 'ink' });

  const profile = within(row);

  expect(
    profile.getByText(
      'No Pine account can draw. Allow pictures for one, or make another model the default.',
    ),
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

  const row = await rendered.findByRole('listitem', { name: 'ink' });

  const profile = within(row);

  await user.click(profile.getByRole('button', { name: 'Edit ink' }));

  const dialog = within(rendered.getByRole('dialog', { name: 'Edit ink' }));

  expect(dialog.getByLabelText('Provider')).toHaveDisplayValue('pine (unavailable)');
  expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled();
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
  expect(rendered.getByRole('button', { name: 'Add by hand' })).toBeDisabled();

  expect(
    rendered.getByText('You have 20 models, which is the most. Remove one to add another.'),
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
  await user.click(rendered.getByRole('button', { name: 'Add by hand' }));

  const form = within(rendered.getByRole('form', { name: 'Add a model by hand' }));

  await user.type(form.getByLabelText('Name'), 'etch');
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
  await user.click(rendered.getByRole('button', { name: 'Clear filters' }));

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

  const row = await rendered.findByRole('listitem', { name: 'ink' });

  const profile = within(row);
  const other = within(rendered.getByRole('listitem', { name: 'wash' }));

  expect(other.getByRole('button', { name: 'Edit wash' })).toBeDisabled();

  await user.click(profile.getByRole('button', { name: 'Actions for ink' }));

  expect(profile.getByRole('menuitem', { name: 'Remove' })).toBeEnabled();

  await user.keyboard('{Escape}');
  await user.click(profile.getByRole('button', { name: 'Edit ink' }));

  const dialog = within(rendered.getByRole('dialog', { name: 'Edit ink' }));

  await user.selectOptions(dialog.getByLabelText('Provider'), 'Oak');
  await user.click(dialog.getByRole('button', { name: 'Save' }));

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

  const row = await rendered.findByRole('listitem', { name: 'ink' });

  const profile = within(row);
  const other = within(rendered.getByRole('listitem', { name: 'chalk' }));

  await user.click(profile.getByRole('button', { name: 'Actions for ink' }));

  expect(
    rendered.getByText(
      'Restore pine and birch in this installation of nixie before you change models.',
    ),
  ).toBeVisible();

  expect(profile.getByRole('menuitem', { name: 'Remove' })).toBeDisabled();
  expect(profile.getByRole('button', { name: 'Edit ink' })).toBeDisabled();

  await user.keyboard('{Escape}');
  await user.click(other.getByRole('button', { name: 'Actions for chalk' }));

  expect(other.getByRole('menuitem', { name: 'Make it the default' })).toBeDisabled();
  expect(rendered.queryByText(/make another model the default/iu)).toBeNull();
  expect(rendered.getByRole('button', { name: 'Add model' })).toBeDisabled();
});

test('it shows one pictures use for each account that a model draws with, and marks a model with none', async () => {
  const ctx = setupTest();

  ctx.updateValue('images.read-settings', {
    defaultProfile: 'ink',
    profiles: {
      ink: { provider: 'oak', model: 'line', connectionID: 'account-oak' },
      wash: { provider: 'oak', model: 'wash', connectionID: 'account-oak' },
      chalk: { provider: 'elm', model: 'chalk', connectionID: 'account-elm' },
      plain: { provider: 'elm', model: 'plain' },
    },
    providers: [
      { id: 'oak', name: 'Oak', isConnected: true },
      { id: 'elm', name: 'Elm', isConnected: true },
    ],
  });

  const rendered = render(<RouterProvider router={ctx.router} />, {
    nixie: ctx.nixie,
    modules: [
      {
        name: 'models',
        AccountControls: (props) => <p>{`${props.purpose} ${JSON.stringify(props.account)}`}</p>,
      },
    ],
  });

  const uses = await rendered.findAllByText(/^pictures/u);

  const waiting = rendered
    .getAllByRole('listitem')
    .filter((row) => within(row).queryByText('Needs an account') !== null)
    .map((row) => row.getAttribute('aria-label'));

  expect(waiting).toStrictEqual(['plain']);

  expect(uses.map((use) => use.textContent)).toStrictEqual([
    'pictures {"connectionID":"account-oak"}',
    'pictures {"connectionID":"account-elm"}',
  ]);
});

test('it removes a model once you confirm, and takes the focus to Add model', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();

  const settings = {
    defaultProfile: 'wash',
    profiles: {
      ink: { provider: 'oak', model: 'line' },
      wash: { provider: 'oak', model: 'wash' },
    },
    providers: [{ id: 'oak', name: 'Oak', isConnected: true }],
  };

  ctx.updateValue('images.read-settings', settings);
  ctx.updateValue('images.change-settings', null);

  const rendered = render(<RouterProvider router={ctx.router} />, { nixie: ctx.nixie });

  const actions = await rendered.findByRole('button', { name: 'Actions for ink' });

  await user.click(actions);
  await user.click(rendered.getByRole('menuitem', { name: 'Remove' }));

  ctx.updateValue('images.read-settings', {
    ...settings,
    profiles: { wash: settings.profiles.wash },
  });

  const question = within(rendered.getByRole('dialog', { name: 'Remove ink?' }));

  await user.click(question.getByRole('button', { name: 'Remove' }));

  await waitFor(() => {
    expect(rendered.getByRole('button', { name: 'Add model' })).toHaveFocus();
  });

  expect(
    ctx.calls.find((call) => call.operation === 'images.change-settings')?.input,
  ).toStrictEqual({ profiles: { wash: { provider: 'oak', model: 'wash' } } });
});

test('it makes a model the default without sending the profiles', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();

  ctx.updateValue('images.read-settings', {
    defaultProfile: 'wash',
    profiles: {
      ink: { provider: 'oak', model: 'line' },
      wash: { provider: 'oak', model: 'wash' },
    },
    providers: [{ id: 'oak', name: 'Oak', isConnected: true }],
  });

  ctx.updateValue('images.change-settings', null);

  const rendered = render(<RouterProvider router={ctx.router} />, { nixie: ctx.nixie });

  const actions = await rendered.findByRole('button', { name: 'Actions for ink' });

  await user.click(actions);
  await user.click(rendered.getByRole('menuitem', { name: 'Make it the default' }));

  await waitFor(() => {
    expect(
      ctx.calls.find((call) => call.operation === 'images.change-settings')?.input,
    ).toStrictEqual({ defaultProfile: 'ink' });
  });
});
