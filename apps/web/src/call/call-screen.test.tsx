import { expect, onTestFinished, spyOn, test } from 'bun:test';
import { network } from '@heynixie/mock-server';
import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router';
import { act, fireEvent, within } from '@testing-library/react';
import type { Clock } from '@zgeoff/std';
import { systemClock } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import { createFakeClock } from '@zgeoff/testing/clock';
import { HttpResponse, http } from 'msw';
import { buildStubCallEnvironment } from '../test-utils/build-stub-call-environment';
import { createDeviceSession } from '../test-utils/create-device-session';
import { store } from '../test-utils/mocks/store';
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

  const callRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/call',
    validateSearch: (search: Record<string, unknown>): { ring?: string } =>
      typeof search['ring'] === 'string' ? { ring: search['ring'] } : {},
    component: () => <CallScreen {...callRoute.useSearch()} />,
  });

  const routeTree = rootRoute.addChildren([callRoute]);

  return {
    ...stub,
    mount: (entry = '/call', clock: Clock = systemClock) =>
      render(
        <RouterProvider
          router={createRouter({
            history: createMemoryHistory({ initialEntries: [entry] }),
            routeTree,
          })}
        />,
        { clock },
      ),
  };
}

test('it shows a ringing call from its link, with Answer and Decline and no start button', async () => {
  await createDeviceSession();

  network.use(
    http.post('https://nixie.test/rpc/calls/get', () =>
      HttpResponse.json({
        json: { callID: 'r1', state: 'ringing', thread: 'rt1', endedBy: null, reconnect: null },
        meta: [],
      }),
    ),
  );

  const ctx = setupTest();
  const rendered = ctx.mount('/call?ring=r1');

  const ringing = await rendered.findByRole('region', { name: 'Incoming call' });

  expect({
    buttons: within(ringing)
      .getAllByRole('button')
      .map((button) => button.textContent),
    start: rendered.queryByRole('button', { name: 'Start a call' }),
  }).toStrictEqual({ buttons: ['Answer', 'Decline'], start: null });
});

test('it answers the ringing call and connects it when the user presses Answer', async () => {
  await createDeviceSession();

  const answered: unknown[] = [];

  network.use(
    http.post('https://nixie.test/rpc/calls/get', () =>
      HttpResponse.json({
        json: {
          callID: 'r1',
          state: answered.length === 0 ? 'ringing' : 'live',
          thread: 'rt1',
          endedBy: null,
          reconnect: null,
        },
        meta: [],
      }),
    ),
    http.post('https://nixie.test/rpc/calls/answer', async (options) => {
      const body = await options.request.json();

      answered.push(body);

      return HttpResponse.json({ json: { callID: 'r1', state: 'connecting' }, meta: [] });
    }),
    http.post('https://nixie.test/rpc/calls/connect', () =>
      HttpResponse.json({
        json: { relayTicket: 'c30c8541-00eb-4b82-a42a-ba81bf6a0cdb' },
        meta: [],
      }),
    ),
  );

  const ctx = setupTest();
  const rendered = ctx.mount('/call?ring=r1');

  const answer = await rendered.findByRole('button', { name: 'Answer' });

  fireEvent.click(answer);

  await rendered.findByRole('button', { name: /hang up/iu });

  expect({
    answered: answered.length,
    tickets: ctx.peers[0]?.answers.length,
  }).toStrictEqual({ answered: 1, tickets: 1 });
});

test('it shows the captions of a call that this device answered', async () => {
  await createDeviceSession();

  const answered: unknown[] = [];

  network.use(
    http.post('https://nixie.test/rpc/calls/get', () =>
      HttpResponse.json({
        json: {
          callID: 'r1',
          state: answered.length === 0 ? 'ringing' : 'live',
          thread: 'rt1',
          endedBy: null,
          reconnect: null,
        },
        meta: [],
      }),
    ),
    http.post('https://nixie.test/rpc/calls/answer', async (options) => {
      const body = await options.request.json();

      answered.push(body);

      return HttpResponse.json({ json: { callID: 'r1', state: 'connecting' }, meta: [] });
    }),
    http.post('https://nixie.test/rpc/calls/connect', () =>
      HttpResponse.json({
        json: { relayTicket: 'c30c8541-00eb-4b82-a42a-ba81bf6a0cdb' },
        meta: [],
      }),
    ),
  );

  const ctx = setupTest();
  const rendered = ctx.mount('/call?ring=r1');

  const answer = await rendered.findByRole('button', { name: 'Answer' });

  fireEvent.click(answer);

  await rendered.findByRole('button', { name: /hang up/iu });

  await store.records.create({
    thread: 'rt1',
    kind: 'call.spoke',
    message: { text: 'Hi, it is me.' },
  });

  const caption = await rendered.findByText('Hi, it is me.');

  expect(caption.closest('section')?.getAttribute('aria-label')).toBe('Captions');
});

test('it shows Answer and Decline again after an answer that failed while the call still rings', async () => {
  await createDeviceSession();

  network.use(
    http.post('https://nixie.test/rpc/calls/get', () =>
      HttpResponse.json({
        json: { callID: 'r1', state: 'ringing', thread: 'rt1', endedBy: null, reconnect: null },
        meta: [],
      }),
    ),
    http.post('https://nixie.test/rpc/calls/answer', () =>
      HttpResponse.json(
        { json: { defined: false, code: 'INTERNAL_SERVER_ERROR', message: 'no' } },
        { status: 500 },
      ),
    ),
  );

  const ctx = setupTest();
  const rendered = ctx.mount('/call?ring=r1');

  const answer = await rendered.findByRole('button', { name: 'Answer' });

  fireEvent.click(answer);

  const again = await rendered.findByRole('button', { name: 'Try again' });

  fireEvent.click(again);

  const ringing = await rendered.findByRole('region', { name: 'Incoming call' });

  expect(
    within(ringing)
      .getAllByRole('button')
      .map((button) => button.textContent),
  ).toStrictEqual(['Answer', 'Decline']);
});

test('it answers again with the same action ID after the reply to an answer got lost, and connects the call', async () => {
  await createDeviceSession();

  const answered: unknown[] = [];

  network.use(
    http.post('https://nixie.test/rpc/calls/get', () =>
      HttpResponse.json({
        json: {
          callID: 'r1',
          state: answered.length === 0 ? 'ringing' : 'connecting',
          thread: 'rt1',
          endedBy: null,
          reconnect: null,
        },
        meta: [],
      }),
    ),
    http.post('https://nixie.test/rpc/calls/answer', async (options) => {
      const body = await options.request.json();

      answered.push(body);

      return answered.length === 1
        ? HttpResponse.error()
        : HttpResponse.json({ json: { callID: 'r1', state: 'connecting' }, meta: [] });
    }),
    http.post('https://nixie.test/rpc/calls/connect', () =>
      HttpResponse.json({
        json: { relayTicket: 'c30c8541-00eb-4b82-a42a-ba81bf6a0cdb' },
        meta: [],
      }),
    ),
  );

  const ctx = setupTest();
  const rendered = ctx.mount('/call?ring=r1');

  const answer = await rendered.findByRole('button', { name: 'Answer' });

  fireEvent.click(answer);

  const again = await rendered.findByRole('button', { name: 'Try again' });

  fireEvent.click(again);

  await rendered.findByText('The call did not connect. Answer again to connect it.');

  fireEvent.click(rendered.getByRole('button', { name: 'Answer' }));

  await rendered.findByRole('button', { name: /hang up/iu });

  expect(answered).toStrictEqual([
    { json: { callID: 'r1', clientActionID: expect.any(String) } },
    answered[0],
  ]);
});

test('it says a call that this device answered and could not connect has ended, with no hang-up text', async () => {
  await createDeviceSession();

  const call: { state: string; endedBy: string | null } = { state: 'ringing', endedBy: null };

  network.use(
    http.post('https://nixie.test/rpc/calls/get', () =>
      HttpResponse.json({
        json: { callID: 'r1', ...call, thread: 'rt1', reconnect: null },
        meta: [],
      }),
    ),
    http.post('https://nixie.test/rpc/calls/answer', () => {
      call.state = 'connecting';

      return HttpResponse.json({ json: { callID: 'r1', state: 'connecting' }, meta: [] });
    }),
    http.post('https://nixie.test/rpc/calls/connect', () =>
      HttpResponse.json(
        { json: { defined: false, code: 'INTERNAL_SERVER_ERROR', message: 'no' } },
        { status: 500 },
      ),
    ),
    http.post('https://nixie.test/rpc/calls/hangUp', () => {
      call.state = 'ended';
      call.endedBy = 'you';

      return HttpResponse.json({
        json: { callID: 'r1', state: 'ended', endedBy: 'you' },
        meta: [],
      });
    }),
  );

  const ctx = setupTest();
  const rendered = ctx.mount('/call?ring=r1');

  const answer = await rendered.findByRole('button', { name: 'Answer' });

  fireEvent.click(answer);

  const again = await rendered.findByRole('button', { name: 'Try again' });

  fireEvent.click(again);

  const over = await rendered.findByText('The call did not connect, and it has ended.');

  expect([over.textContent, rendered.queryByText('You hung up.')]).toStrictEqual([
    'The call did not connect, and it has ended.',
    null,
  ]);
});

test('it declines the ringing call when the user presses Decline, and opens no microphone', async () => {
  await createDeviceSession();

  network.use(
    http.post('https://nixie.test/rpc/calls/get', () =>
      HttpResponse.json({
        json: { callID: 'r1', state: 'ringing', thread: 'rt1', endedBy: null, reconnect: null },
        meta: [],
      }),
    ),
    http.post('https://nixie.test/rpc/calls/hangUp', () =>
      HttpResponse.json({ json: { callID: 'r1', state: 'ended', endedBy: 'declined' }, meta: [] }),
    ),
  );

  const ctx = setupTest();
  const rendered = ctx.mount('/call?ring=r1');

  const decline = await rendered.findByRole('button', { name: 'Decline' });

  fireEvent.click(decline);

  const declined = await rendered.findByText('You declined the call.');

  expect([declined.textContent, ctx.microphoneRequests()]).toStrictEqual([
    'You declined the call.',
    0,
  ]);
});

test('it says another device answered a call that no longer rings, and offers no Answer', async () => {
  await createDeviceSession();

  network.use(
    http.post('https://nixie.test/rpc/calls/get', () =>
      HttpResponse.json({
        json: { callID: 'r1', state: 'connecting', thread: 'rt1', endedBy: null, reconnect: null },
        meta: [],
      }),
    ),
  );

  const ctx = setupTest();
  const rendered = ctx.mount('/call?ring=r1');

  const over = await rendered.findByText('Another device answered this call.');

  expect([over.textContent, rendered.queryByRole('button', { name: 'Answer' })]).toStrictEqual([
    'Another device answered this call.',
    null,
  ]);
});

test('it says a ring that went unanswered has ended, and offers to start a call instead', async () => {
  await createDeviceSession();

  network.use(
    http.post('https://nixie.test/rpc/calls/get', () =>
      HttpResponse.json({
        json: { callID: 'r1', state: 'ended', thread: 'rt1', endedBy: 'missed', reconnect: null },
        meta: [],
      }),
    ),
  );

  const ctx = setupTest();
  const rendered = ctx.mount('/call?ring=r1');

  const over = await rendered.findByText('The call went unanswered.');

  expect({
    text: over.textContent,
    answer: rendered.queryByRole('button', { name: 'Answer' }),
    instead: rendered.getByRole('button', { name: 'Start a call instead' }).textContent,
  }).toStrictEqual({
    text: 'The call went unanswered.',
    answer: null,
    instead: 'Start a call instead',
  });
});

test('it says the call no longer rings when the answer comes too late, and then offers a new call', async () => {
  await createDeviceSession();

  network.use(
    http.post('https://nixie.test/rpc/calls/get', () =>
      HttpResponse.json({
        json: { callID: 'r1', state: 'ringing', thread: 'rt1', endedBy: null, reconnect: null },
        meta: [],
      }),
    ),
    http.post('https://nixie.test/rpc/calls/answer', () =>
      HttpResponse.json(
        {
          json: {
            defined: true,
            code: 'WRONG_STATE',
            message: 'The call is not ringing',
          },
        },
        { status: 409 },
      ),
    ),
  );

  const ctx = setupTest();
  const rendered = ctx.mount('/call?ring=r1');

  const answer = await rendered.findByRole('button', { name: 'Answer' });

  fireEvent.click(answer);

  const refusal = await rendered.findByRole('alert');

  const refusalText = refusal.textContent;

  fireEvent.click(rendered.getByRole('button', { name: 'Try again' }));

  const start = await rendered.findByRole('button', { name: 'Start a call' });

  expect({
    refusal: refusalText,
    start: start.textContent,
    ringing: rendered.queryByRole('region', { name: 'Incoming call' }),
  }).toStrictEqual({
    refusal: 'This call is no longer ringing. Another device answered it, or it ended.',
    start: 'Start a call',
    ringing: null,
  });
});

test('it turns do not disturb on from the call screen', async () => {
  await createDeviceSession();

  const setting = { on: false };

  network.use(
    http.post('https://nixie.test/rpc/calls/getDoNotDisturb', () =>
      HttpResponse.json({ json: { on: setting.on }, meta: [] }),
    ),
    http.post('https://nixie.test/rpc/calls/setDoNotDisturb', () => {
      setting.on = true;

      return HttpResponse.json({ json: { on: true }, meta: [] });
    }),
  );

  const ctx = setupTest();
  const rendered = ctx.mount();

  const toggle = await rendered.findByRole('checkbox', { name: 'Do not disturb' });

  fireEvent.click(toggle);

  const checked = await rendered.findByRole('checkbox', { name: 'Do not disturb', checked: true });

  expect([checked.isSameNode(toggle), setting.on]).toStrictEqual([true, true]);
});

test('it says the budget ran out when the hang-up reply names the budget before any live read says so', async () => {
  await createDeviceSession();

  network.use(
    http.post('https://nixie.test/rpc/calls/start', () =>
      HttpResponse.json({ json: { callID: 'c1', state: 'connecting', thread: 't1' }, meta: [] }),
    ),
    http.post('https://nixie.test/rpc/calls/connect', () =>
      HttpResponse.json({
        json: { relayTicket: 'c30c8541-00eb-4b82-a42a-ba81bf6a0cdb' },
        meta: [],
      }),
    ),
    http.post('https://nixie.test/rpc/calls/get', () =>
      HttpResponse.json({
        json: { callID: 'c1', state: 'live', thread: 't1', endedBy: null, reconnect: null },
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

test('it shows the captions of both speakers as they arrive, and keeps them coming after a reconnect', async () => {
  await createDeviceSession();

  network.use(
    http.post('https://nixie.test/rpc/calls/start', () =>
      HttpResponse.json({ json: { callID: 'c1', state: 'connecting', thread: 't1' }, meta: [] }),
    ),
    http.post('https://nixie.test/rpc/calls/connect', () =>
      HttpResponse.json({
        json: { relayTicket: 'c30c8541-00eb-4b82-a42a-ba81bf6a0cdb' },
        meta: [],
      }),
    ),
    http.post('https://nixie.test/rpc/calls/get', () =>
      HttpResponse.json({
        json: { callID: 'c1', state: 'live', thread: 't1', endedBy: null, reconnect: null },
        meta: [],
      }),
    ),
  );

  const ctx = setupTest();
  const rendered = ctx.mount();

  const start = await rendered.findByRole('button', { name: 'Start a call' });

  fireEvent.click(start);

  await rendered.findByRole('button', { name: /hang up/iu });
  await store.records.create({ thread: 't1', kind: 'call.spoke', message: { text: 'Hi there!' } });

  await store.records.create({
    thread: 't1',
    kind: 'owner_message',
    message: { text: 'what is on today', spans: [{ start: 0, end: 16, source: 'dictated' }] },
  });

  await rendered.findByText('what is on today');

  ctx.peers[0]?.emitConnectionState('failed');

  await rendered.findByText('Reconnecting');

  await waitFor(() => {
    expect(ctx.peers[1]?.answers).toStrictEqual(['c30c8541-00eb-4b82-a42a-ba81bf6a0cdb']);
  });

  ctx.peers[1]?.emitConnectionState('connected');

  await rendered.findByText('Connected');

  await store.records.create({
    thread: 't1',
    kind: 'call.spoke',
    message: { text: 'Back again.' },
  });

  await rendered.findByText('Back again.');

  const captions = rendered.getByRole('region', { name: 'Captions' });

  expect(
    within(captions)
      .getAllByRole('listitem')
      .map((item) => item.textContent),
  ).toStrictEqual(['nixie: Hi there!', 'You: what is on today', 'nixie: Back again.']);
});

test('it shows the code block in the card of a code run proposal that the call made', async () => {
  await createDeviceSession();

  network.use(
    http.post('https://nixie.test/rpc/calls/start', () =>
      HttpResponse.json({ json: { callID: 'c1', state: 'connecting', thread: 't1' }, meta: [] }),
    ),
    http.post('https://nixie.test/rpc/calls/connect', () =>
      HttpResponse.json({
        json: { relayTicket: 'c30c8541-00eb-4b82-a42a-ba81bf6a0cdb' },
        meta: [],
      }),
    ),
    http.post('https://nixie.test/rpc/calls/get', () =>
      HttpResponse.json({
        json: { callID: 'c1', state: 'live', thread: 't1', endedBy: null, reconnect: null },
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
      skillsAccess: 'read-only',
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
    within(block).getByText('Skills (read-only): charts').textContent,
    within(block).getByText('data/orders.csv (image)').textContent,
  ]).toStrictEqual(['Skills (read-only): charts', 'data/orders.csv (image)']);
});

test('it times a call by the clock it is given', async () => {
  await createDeviceSession();

  const answered: unknown[] = [];

  network.use(
    http.post('https://nixie.test/rpc/calls/get', () =>
      HttpResponse.json({
        json: {
          callID: 'r1',
          state: answered.length === 0 ? 'ringing' : 'live',
          thread: 'rt1',
          endedBy: null,
          reconnect: null,
        },
        meta: [],
      }),
    ),
    http.post('https://nixie.test/rpc/calls/answer', async (options) => {
      const body = await options.request.json();

      answered.push(body);

      return HttpResponse.json({ json: { callID: 'r1', state: 'connecting' }, meta: [] });
    }),
    http.post('https://nixie.test/rpc/calls/connect', () =>
      HttpResponse.json({
        json: { relayTicket: 'c30c8541-00eb-4b82-a42a-ba81bf6a0cdb' },
        meta: [],
      }),
    ),
  );

  const clock = createFakeClock({ startMs: Date.parse('2031-02-03T04:05:06.000Z') });
  const ctx = setupTest();
  const rendered = ctx.mount('/call?ring=r1', clock);

  const answer = await rendered.findByRole('button', { name: 'Answer' });

  fireEvent.click(answer);

  const callTime = await rendered.findByLabelText('Call time');

  act(() => {
    clock.advance(65_000);
  });

  expect(callTime).toHaveTextContent('1:05');
});

test('it frees a saved call log once the clock it is given passes a second', async () => {
  await createDeviceSession();

  const answered: unknown[] = [];

  network.use(
    http.post('https://nixie.test/rpc/calls/get', () =>
      HttpResponse.json({
        json: {
          callID: 'r1',
          state: answered.length === 0 ? 'ringing' : 'live',
          thread: 'rt1',
          endedBy: null,
          reconnect: null,
        },
        meta: [],
      }),
    ),
    http.post('https://nixie.test/rpc/calls/answer', async (options) => {
      const body = await options.request.json();

      answered.push(body);

      return HttpResponse.json({ json: { callID: 'r1', state: 'connecting' }, meta: [] });
    }),
    http.post('https://nixie.test/rpc/calls/connect', () =>
      HttpResponse.json({
        json: { relayTicket: 'c30c8541-00eb-4b82-a42a-ba81bf6a0cdb' },
        meta: [],
      }),
    ),
  );

  const clock = createFakeClock({ startMs: Date.parse('2031-02-03T04:05:06.000Z') });
  const ctx = setupTest();
  const rendered = ctx.mount('/call?ring=r1', clock);

  const answer = await rendered.findByRole('button', { name: 'Answer' });

  fireEvent.click(answer);

  await rendered.findByLabelText('Call time');

  // happy-dom follows a clicked link as a page load, so the test stops the click.
  const click = spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  const revoked = spyOn(URL, 'revokeObjectURL');

  onTestFinished(() => {
    click.mockRestore();
    revoked.mockRestore();
  });

  fireEvent.click(rendered.getByRole('button', { name: 'Save call log' }));

  act(() => {
    clock.advance(1000);
  });

  expect(revoked).toHaveBeenCalledTimes(1);
});
