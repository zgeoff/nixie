import { expect, test } from 'bun:test';
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRouter,
} from '@tanstack/react-router';
import { waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { isRecord } from '@zgeoff/std';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { render } from '../../system/test-utils/render.tsx';
import { codingModule } from './coding-module.tsx';
import { CodingPage, CodingServicePage } from './coding-page.tsx';
import type { ConnectedService } from './types.ts';

function setupTest(service: ConnectedService | null) {
  const stub = buildStubNixie({
    'coding.read-service': { service },
    'coding.list': { sessions: [] },
    'coding.connect': { serviceID: 'service-1' },
    'coding.disconnect': { letGo: 2 },
  });

  return {
    stub,
    refresh: (next: ConnectedService) => {
      stub.updateValue('coding.read-service', { service: next });
      globalThis.dispatchEvent(new Event('visibilitychange'));
    },
    user: userEvent.setup(),
    page: renderWithRouter(<CodingServicePage />, { nixie: stub.nixie }),
    loseService: () => {
      stub.updateResult('coding.read-service', {
        kind: 'unreachable',
        operation: 'coding.read-service',
      });
    },
    readPresses: () =>
      stub.calls
        .filter((call) => call.clientActionID !== undefined)
        .map((call) => ({ operation: call.operation, input: call.input })),
  };
}

test('it keeps connection details off Coding and links to the service and back', async () => {
  const stub = buildStubNixie({
    'coding.read-service': { service: null },
    'coding.list': { sessions: [] },
  });

  const root = createRootRoute();

  const router = createRouter({
    history: createMemoryHistory({ initialEntries: ['/coding'] }),
    routeTree: root.addChildren(codingModule.routes?.(root) ?? []),
  });

  const view = render(<RouterProvider router={router} />, { nixie: stub.nixie });
  const user = userEvent.setup();

  await view.findByText('No coding service is connected.');

  expect(view.queryByLabelText('Key')).toBeNull();

  await user.click(view.getByRole('link', { name: 'Coding service' }));
  await view.findByLabelText('Key');

  expect(router.state.location.pathname).toBe('/coding-service');
  expect(view.queryByRole('heading', { name: 'Open sessions' })).toBeNull();

  await user.click(view.getByRole('link', { name: 'Coding' }));
  await view.findByRole('heading', { name: 'Open sessions' });

  expect(router.state.location.pathname).toBe('/coding');
});

test('it flags a refused key on Coding and keeps disconnect in the service settings', async () => {
  const stub = buildStubNixie({
    'coding.read-service': {
      service: {
        url: 'https://coding.example/',
        within: null,
        targets: ['studio/default'],
        agent: null,
        principal: 'nixie',
        keyRefused: 'No longer valid',
      },
    },
    'coding.list': { sessions: [] },
  });

  const view = renderWithRouter(<CodingPage />, { nixie: stub.nixie });

  const alert = await view.findByRole('alert');

  expect(alert).toHaveTextContent('The coding service refused its key.');
  expect(view.queryByRole('button', { name: 'Disconnect' })).toBeNull();
  expect(view.queryByLabelText('Key')).toBeNull();
});

test('it connects a service with the machines you list, then takes the key off the page', async () => {
  const ctx = setupTest(null);

  const address = await ctx.page.findByLabelText('Address');

  await ctx.user.type(address, 'https://coding.example');
  await ctx.user.type(ctx.page.getByLabelText('Key'), 'pear-pear-pear');

  await ctx.user.type(
    ctx.page.getByLabelText('Machines, the usual one first'),
    'studio/default, attic/default',
  );

  await ctx.user.click(ctx.page.getByRole('button', { name: 'Save' }));
  await ctx.page.findByText('Saved.');

  expect({
    presses: ctx.readPresses(),
    key: ctx.page.queryByDisplayValue('pear-pear-pear'),
    disconnect: ctx.page.queryByRole('button', { name: 'Disconnect' }),
  }).toStrictEqual({
    presses: [
      {
        operation: 'coding.connect',
        input: {
          url: 'https://coding.example',
          key: 'pear-pear-pear',
          principal: 'nixie',
          targets: ['studio/default', 'attic/default'],
        },
      },
    ],
    key: null,
    disconnect: null,
  });
});

test('it refuses a machine with no target, names the form, and sends nothing', async () => {
  const ctx = setupTest(null);

  const address = await ctx.page.findByLabelText('Address');

  await ctx.user.type(address, 'https://coding.example');
  await ctx.user.type(ctx.page.getByLabelText('Key'), 'pear-pear-pear');

  await ctx.user.type(
    ctx.page.getByLabelText('Machines, the usual one first'),
    'studio, attic/default',
  );

  await ctx.user.click(ctx.page.getByRole('button', { name: 'Save' }));

  const alert = await ctx.page.findByRole('alert');

  expect({ alert: alert.textContent, presses: ctx.readPresses() }).toStrictEqual({
    alert:
      'The coding service was not connected. Write each machine as daemon/target, such as studio/default. This one has another form: studio.',
    presses: [],
  });
});

test('it asks for a new key once the service refused the one it has', async () => {
  const ctx = setupTest({
    url: 'https://coding.example/',
    within: null,
    targets: ['studio/default'],
    agent: null,
    principal: 'nixie',
    keyRefused: 'it does not take this key',
  });

  const alert = await ctx.page.findByRole('alert');

  expect(alert).toHaveTextContent(
    'The service refused the key: it does not take this key. Paste a new key.',
  );
});

test('it keeps the key you typed when it can no longer read the service', async () => {
  const ctx = setupTest(null);

  const key = await ctx.page.findByLabelText('Key');

  await ctx.user.type(key, 'pear-pear-pear');

  ctx.loseService();
  globalThis.dispatchEvent(new Event('visibilitychange'));

  await ctx.page.findByText('The coding service did not load.', { exact: false });

  expect(ctx.page.queryByDisplayValue('pear-pear-pear')).toBeInTheDocument();
});

test('it disconnects on a second press', async () => {
  const ctx = setupTest({
    url: 'https://coding.example/',
    within: null,
    targets: ['studio/default'],
    agent: null,
    principal: 'nixie',
    keyRefused: null,
  });

  const disconnect = await ctx.page.findByRole('button', { name: 'Disconnect' });

  await ctx.user.click(disconnect);

  expect(
    ctx.page.getByRole('dialog', { name: 'Disconnect the coding service?' }),
  ).toHaveTextContent('The sessions keep running.');

  expect(ctx.page.getByRole('button', { name: 'Keep it' })).toHaveFocus();

  await ctx.user.click(ctx.page.getByRole('button', { name: 'Disconnect it' }));

  await waitFor(() => {
    expect(ctx.readPresses()).toStrictEqual([{ operation: 'coding.disconnect', input: {} }]);
  });
});

test('it links open and past coding sessions from Coding', async () => {
  const user = userEvent.setup();
  const stub = buildStubNixie({ 'coding.read-service': { service: null } });

  stub.updateValueByInput('coding.list', (input) => ({
    sessions:
      isRecord(input) && input['ended'] === true
        ? [
            {
              codingID: 'map',
              name: 'Draw a trail map',
              state: 'ended',
              how: 'started',
              lastEventAtMs: null,
            },
          ]
        : [
            {
              codingID: 'signs',
              name: 'Replace trail signs',
              state: 'waiting',
              how: 'started',
              lastEventAtMs: null,
            },
          ],
  }));

  const rendered = renderWithRouter(<CodingPage />, {
    nixie: stub.nixie,
  });

  const past = await rendered.findByRole('link', { name: 'Draw a trail map' });
  const active = await rendered.findByRole('link', { name: 'Replace trail signs' });

  await user.click(active);

  expect({
    path: rendered.router.state.location.pathname,
    past: past.getAttribute('href'),
  }).toStrictEqual({ path: '/coding/signs', past: '/coding/map' });
});

test('it filters both lists as you type and clears the search with Escape', async () => {
  const user = userEvent.setup();
  const stub = buildStubNixie({ 'coding.read-service': { service: null } });

  stub.updateValueByInput('coding.list', (input) => ({
    sessions:
      isRecord(input) && input['ended'] === true
        ? [
            {
              codingID: 'roof',
              name: 'Paint roof',
              state: 'ended',
              how: 'started',
              lastEventAtMs: null,
            },
          ]
        : [
            {
              codingID: 'shed',
              name: 'Build shed',
              state: 'waiting',
              how: 'started',
              lastEventAtMs: null,
            },
          ],
  }));

  const view = renderWithRouter(<CodingPage />, { nixie: stub.nixie });

  await view.findByRole('link', { name: 'Build shed' });

  const search = view.getByLabelText('Find a session');

  await user.type(search, 'waiting');

  expect(view.getByRole('link', { name: 'Build shed' })).toBeVisible();
  expect(view.queryByRole('link', { name: 'Paint roof' })).toBeNull();

  await user.clear(search);
  await user.type(search, 'ROOF');

  expect(view.queryByRole('link', { name: 'Build shed' })).toBeNull();
  expect(view.getByRole('link', { name: 'Paint roof' })).toBeVisible();

  await user.keyboard('{Escape}');

  expect(view.getByRole('link', { name: 'Build shed' })).toBeVisible();
});

test('it replaces saved machines and the agent when the same service changes elsewhere', async () => {
  const connected: ConnectedService = {
    url: 'https://coding.example/',
    principal: 'nixie',
    targets: ['studio/default'],
    agent: null,
    within: null,
    keyRefused: null,
  };

  const ctx = setupTest(connected);

  const key = await ctx.page.findByLabelText('Key');

  await ctx.user.type(key, 'pear-pear');
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Save' }));
  await ctx.page.findByText('Saved.');

  ctx.refresh({ ...connected, targets: ['loft/default'], agent: 'orchard' });

  await ctx.page.findByText(/loft\/default/u);

  expect(ctx.page.queryByText('Saved.')).toBeNull();
  expect(ctx.page.getByLabelText('Machines, the usual one first')).toHaveValue('loft/default');

  expect(ctx.page.getByLabelText('The usual coding agent, if not the service’s own')).toHaveValue(
    'orchard',
  );
});

test('it closes the disconnect question when another connection replaces it', async () => {
  const connected: ConnectedService = {
    url: 'https://coding.example/',
    principal: 'nixie',
    targets: ['studio/default'],
    agent: null,
    within: null,
    keyRefused: null,
  };

  const ctx = setupTest(connected);

  const button = await ctx.page.findByRole('button', { name: 'Disconnect' });

  await ctx.user.click(button);

  ctx.refresh({ ...connected, url: 'https://other.example/' });

  await ctx.page.findByText(/other\.example/u);

  expect(ctx.page.queryByRole('button', { name: 'Disconnect it' })).toBeNull();
});

test('it shows the stored address and sign-in name after the first save', async () => {
  const ctx = setupTest(null);

  const address = await ctx.page.findByLabelText('Address');

  const principal = ctx.page.getByLabelText('The name nixie signs in with');

  await ctx.user.type(address, 'https://coding.example/mcp/');
  await ctx.user.clear(principal);
  await ctx.user.type(principal, '  marigold  ');
  await ctx.user.type(ctx.page.getByLabelText('Key'), 'pear-pear');
  await ctx.user.type(ctx.page.getByLabelText('Machines, the usual one first'), 'studio/default');

  ctx.stub.updateValue('coding.read-service', {
    service: {
      url: 'https://coding.example',
      principal: 'marigold',
      targets: ['studio/default'],
      agent: null,
      within: null,
      keyRefused: null,
    },
  });

  await ctx.user.click(ctx.page.getByRole('button', { name: 'Save' }));
  await ctx.page.findByRole('button', { name: 'Disconnect' });

  expect(address).toHaveValue('https://coding.example');
  expect(principal).toHaveValue('marigold');
  expect(ctx.page.getByText('Saved.')).toBeVisible();
});

test.each([
  { typed: 'https://coding.example/', stored: 'https://coding.example' },
  { typed: 'https://coding.example/mcp', stored: 'https://coding.example' },
  { typed: 'https://CODING.example:443/garden/mcp/', stored: 'https://coding.example/garden' },
])(
  'it keeps edits made during the first connection to $typed when the service appears',
  async (row) => {
    const connected: ConnectedService = {
      url: row.stored,
      principal: 'nixie',
      targets: ['studio/default'],
      agent: null,
      within: null,
      keyRefused: null,
    };

    const ctx = setupTest(null);
    const gate = ctx.stub.hold('coding.connect');

    const address = await ctx.page.findByLabelText('Address');

    const key = ctx.page.getByLabelText('Key');
    const machines = ctx.page.getByLabelText('Machines, the usual one first');

    await ctx.user.type(address, row.typed);
    await ctx.user.type(ctx.page.getByLabelText('The name nixie signs in with'), '  ');
    await ctx.user.type(key, 'pear-pear');
    await ctx.user.type(machines, 'studio/default');
    await ctx.user.click(ctx.page.getByRole('button', { name: 'Save' }));
    await ctx.page.findByRole('button', { name: 'Connecting…' });
    await ctx.user.type(machines, ', loft/default');
    await ctx.user.clear(key);
    await ctx.user.type(key, 'plum-plum');

    ctx.stub.updateValue('coding.read-service', { service: connected });
    gate.resolve();

    await ctx.page.findByRole('button', { name: 'Disconnect' });

    expect(ctx.page.getByLabelText('Key')).toHaveValue('plum-plum');
    expect(ctx.page.getByRole('button', { name: 'Save' })).toBeEnabled();

    expect(ctx.page.getByLabelText('Machines, the usual one first')).toHaveValue(
      'studio/default, loft/default',
    );

    expect(ctx.page.queryByText('Saved.')).toBeNull();
  },
);

test('it protects a draft when the same service changes while editing', async () => {
  const connected: ConnectedService = {
    url: 'https://coding.example/',
    principal: 'nixie',
    targets: ['studio/default'],
    agent: null,
    within: null,
    keyRefused: null,
  };

  const ctx = setupTest(connected);

  const key = await ctx.page.findByLabelText('Key');

  await ctx.user.type(key, 'pear-pear');

  ctx.refresh({ ...connected, targets: ['loft/default'] });

  await ctx.page.findByText(/loft\/default/u);

  expect(ctx.page.getByRole('button', { name: 'Save' })).toBeDisabled();
  expect(key).toHaveValue('pear-pear');

  await ctx.user.click(ctx.page.getByRole('button', { name: 'Discard my edits' }));

  expect(key).toHaveValue('');
  expect(ctx.page.getByLabelText('Machines, the usual one first')).toHaveValue('loft/default');
});

test('it blocks changes while refreshing and after a failed service read', async () => {
  const connected: ConnectedService = {
    url: 'https://coding.example/',
    principal: 'nixie',
    targets: ['studio/default'],
    agent: null,
    within: null,
    keyRefused: null,
  };

  const ctx = setupTest(connected);

  const key = await ctx.page.findByLabelText('Key');

  await ctx.user.type(key, 'pear-pear');
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Disconnect' }));

  const gate = ctx.stub.hold('coding.read-service');

  ctx.loseService();
  globalThis.dispatchEvent(new Event('visibilitychange'));

  await waitFor(() => {
    expect(ctx.page.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  expect(ctx.page.queryByRole('button', { name: 'Disconnect it' })).toBeNull();

  gate.resolve();

  await ctx.page.findByText('The coding service did not load.', { exact: false });

  expect(ctx.page.getByRole('button', { name: 'Save' })).toBeDisabled();
  expect(ctx.page.queryByRole('button', { name: 'Disconnect' })).toBeNull();
  expect(key).toHaveValue('pear-pear');
});
