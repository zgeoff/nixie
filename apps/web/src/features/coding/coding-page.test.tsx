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
