import { expect, test } from 'bun:test';
import { network } from '@heynixie/mock-server';
import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router';
import { fireEvent, within } from '@testing-library/react';
import { HttpResponse, http } from 'msw';
import { store } from '../mocks/store';
import { buildStubCallEnvironment } from '../test-utils/build-stub-call-environment';
import { createDeviceSession } from '../test-utils/create-device-session';
import { render } from '../test-utils/render';
import { CallEnvironmentContext } from './call-environment';
import { CallProvider } from './call-provider';
import { CallScreen } from './call-screen';

function setupTest() {
  const stub = buildStubCallEnvironment({ microphoneError: null });

  const rootRoute = createRootRoute({
    component: () => (
      <CallEnvironmentContext value={stub.environment}>
        <CallProvider isOn>
          <Outlet />
        </CallProvider>
      </CallEnvironmentContext>
    ),
  });

  const routeTree = rootRoute.addChildren([
    createRoute({ getParentRoute: () => rootRoute, path: '/call', component: CallScreen }),
  ]);

  const router = createRouter({
    history: createMemoryHistory({ initialEntries: ['/call'] }),
    routeTree,
  });

  return { mount: () => render(<RouterProvider router={router} />) };
}

test('it says the budget ran out when the hang-up reply names the budget before any live read says so', async () => {
  await createDeviceSession();

  network.use(
    http.post('https://nixie.test/rpc/calls/start', () =>
      HttpResponse.json({ json: { callID: 'c1', state: 'connecting', thread: 't1' }, meta: [] }),
    ),
    http.post('https://nixie.test/rpc/calls/connect', () =>
      HttpResponse.json({ json: { sdpAnswer: 'answer-1' }, meta: [] }),
    ),
    http.post('https://nixie.test/rpc/calls/get', () =>
      HttpResponse.json({
        json: { callID: 'c1', state: 'live', endedBy: null, reconnect: null },
        meta: [],
      }),
    ),
    http.post('https://nixie.test/rpc/calls/hangUp', () =>
      HttpResponse.json({ json: { callID: 'c1', state: 'ended', endedBy: 'budget' }, meta: [] }),
    ),
  );

  const ctx = setupTest();
  const rendered = ctx.mount();

  const start = await rendered.findByRole('button', { name: 'Start a call' });

  fireEvent.click(start);

  const hangUp = await rendered.findByRole('button', { name: /hang up/iu });

  fireEvent.click(hangUp);

  const ended = await rendered.findByText('The call budget ran out.');

  expect(ended).toBeTruthy();
  expect(rendered.queryByText('You hung up.')).toBeNull();
});

test('it shows the code block in the card of a code run proposal that the call made', async () => {
  await createDeviceSession();

  network.use(
    http.post('https://nixie.test/rpc/calls/start', () =>
      HttpResponse.json({ json: { callID: 'c1', state: 'connecting', thread: 't1' }, meta: [] }),
    ),
    http.post('https://nixie.test/rpc/calls/connect', () =>
      HttpResponse.json({ json: { sdpAnswer: 'answer-1' }, meta: [] }),
    ),
    http.post('https://nixie.test/rpc/calls/get', () =>
      HttpResponse.json({
        json: { callID: 'c1', state: 'live', endedBy: null, reconnect: null },
        meta: [],
      }),
    ),
  );

  await store.approvalRows.create({
    thread: 't1',
    sentence: 'Run code.run.',
    code: {
      runsIn: 'A new sandbox, gone after the run',
      network: 'none',
      credentials: 'none',
      skillsAccess: 'copied in, editable',
      skills: ['charts'],
      files: [{ path: 'data/orders.csv', source: 'image' }],
    },
  });

  const ctx = setupTest();
  const rendered = ctx.mount();

  const start = await rendered.findByRole('button', { name: 'Start a call' });

  fireEvent.click(start);

  const cards = await rendered.findByRole('region', { name: 'Proposals from this call' });
  const block = await within(cards).findByRole('group', { name: 'Code run' });

  expect([
    within(block).getByText('Skills (copied in, editable): charts').textContent,
    within(block).getByText('data/orders.csv (image)').textContent,
  ]).toStrictEqual(['Skills (copied in, editable): charts', 'data/orders.csv (image)']);
});
