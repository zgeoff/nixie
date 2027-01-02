import { expect, mock, onTestFinished, spyOn, test } from 'bun:test';
import { ORPCError } from '@orpc/client';
import { onlineManager } from '@tanstack/react-query';
import type { AnyRoute } from '@tanstack/react-router';
import { Link, createRoute } from '@tanstack/react-router';
import { render, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { WebModule } from '../modules/types.ts';
import { buildLiveStreams } from '../test-utils/build-live-streams.ts';
import { buildMockQuestion } from '../test-utils/build-mock-question.ts';
import { buildMockWireEvent } from '../test-utils/build-mock-wire-event.ts';
import { buildStubLock } from '../test-utils/build-stub-lock.ts';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import type { NixieClient } from '../types.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { SignedInApp } from './signed-in-app.tsx';

test('it reaches failures from activity when the distribution has no Gossip menu', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'kernel.questions': [],
    'kernel.actors': [],
    'kernel.status': { holds: [], failing: [], leftOut: [], refusedPlaces: [] },
    'kernel.activity': {
      records: [],
      nextAfterSeq: 1,
      nextBeforeSeq: null,
      hasMore: false,
      isStoppedEarly: false,
    },
  });

  const rendered = render(
    <SignedInApp
      client={{ ...stub.nixie.client, follow: buildLiveStreams().clientFollow }}
      lock={buildStubLock().lock}
      modules={[]}
      now={() => 600_000}
      onSignedOut={() => {}}
      sessionID="session-1"
      sessionSignal={stub.nixie.sessionSignal}
      you={{ id: 'actor-you', label: 'You' }}
    />,
  );

  const activity = await rendered.findByRole('link', { name: 'Activity' });

  await user.click(activity);

  const link = await rendered.findByRole('link', { name: 'What keeps failing' });

  await user.click(link);

  const page = await rendered.findByText('Nothing keeps failing');

  expect(page).toBeInTheDocument();
});

test('it shows a page only once it knows what the lines above it say', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'kernel.questions': [],
    'kernel.status': { holds: [], failing: [], leftOut: [], refusedPlaces: [] },
  });

  const gate = stub.hold('kernel.status');

  const rendered = render(
    <SignedInApp
      client={{ ...stub.nixie.client, follow: buildLiveStreams().clientFollow }}
      lock={buildStubLock().lock}
      modules={[]}
      now={() => 600_000}
      onSignedOut={() => {}}
      sessionID="session-1"
      sessionSignal={stub.nixie.sessionSignal}
      you={{ id: 'actor-you', label: 'You' }}
    />,
  );

  const link = await rendered.findByRole('link', { name: 'Approvals' });

  await user.click(link);
  await rendered.findByRole('link', { name: 'Approvals', current: 'page' });

  const early = rendered.queryByRole('heading', { name: 'Approvals' });

  gate.resolve();

  await rendered.findByRole('heading', { name: 'Approvals' });

  expect(rendered.getByRole('button', { name: 'Pause nixie' })).toBeInTheDocument();
  expect(early).toBeNull();
});

test('it shows a page at once when the first read of the status fails, while that read tries again', async () => {
  const user = userEvent.setup();
  const stub = buildStubNixie({ 'kernel.questions': [] });
  const gate = stub.hold('kernel.status');

  const rendered = render(
    <SignedInApp
      client={{ ...stub.nixie.client, follow: buildLiveStreams().clientFollow }}
      lock={buildStubLock().lock}
      modules={[]}
      now={() => 600_000}
      onSignedOut={() => {}}
      sessionID="session-1"
      sessionSignal={stub.nixie.sessionSignal}
      you={{ id: 'actor-you', label: 'You' }}
    />,
  );

  const link = await rendered.findByRole('link', { name: 'Approvals' });

  await user.click(link);
  await rendered.findByRole('link', { name: 'Approvals', current: 'page' });

  gate.reject(new TypeError('Failed to fetch'));

  await rendered.findByRole('heading', { name: 'Approvals' });

  expect(rendered.getByText('nixie is out of reach.', { exact: false })).toHaveRole('status');
});

test('it says that nixie is out of reach when you open a page with the device offline', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'kernel.questions': [],
    'kernel.actors': [],
    'kernel.status': { holds: [], failing: [], leftOut: [], refusedPlaces: [] },
  });

  const rendered = render(
    <SignedInApp
      client={{ ...stub.nixie.client, follow: buildLiveStreams().clientFollow }}
      lock={buildStubLock().lock}
      modules={[]}
      now={() => 600_000}
      onSignedOut={() => {}}
      sessionID="session-1"
      sessionSignal={stub.nixie.sessionSignal}
      you={{ id: 'actor-you', label: 'You' }}
    />,
  );

  const link = await rendered.findByRole('link', { name: 'Activity' });

  const gate = stub.hold('kernel.activity');

  onTestFinished(() => {
    onlineManager.setOnline(true);
  });

  onlineManager.setOnline(false);

  await user.click(link);

  await waitFor(() => {
    expect(stub.calls.some((call) => call.operation === 'kernel.activity')).toBe(true);
  });

  gate.reject(new TypeError('Failed to fetch'));

  const notice = await rendered.findByText('nixie is out of reach.', { exact: false });

  expect(notice).toHaveRole('status');
});

test('it reads a page again once the device is back online', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'kernel.questions': [],
    'kernel.actors': [],
    'kernel.status': { holds: [], failing: [], leftOut: [], refusedPlaces: [] },
  });

  const rendered = render(
    <SignedInApp
      client={{ ...stub.nixie.client, follow: buildLiveStreams().clientFollow }}
      lock={buildStubLock().lock}
      modules={[]}
      now={() => 600_000}
      onSignedOut={() => {}}
      sessionID="session-1"
      sessionSignal={stub.nixie.sessionSignal}
      you={{ id: 'actor-you', label: 'You' }}
    />,
  );

  const link = await rendered.findByRole('link', { name: 'Approvals' });

  await user.click(link);
  await rendered.findByRole('heading', { name: 'Approvals' });

  const readTries = () => stub.calls.filter((call) => call.operation === 'kernel.status').length;
  const before = readTries();

  onTestFinished(() => {
    onlineManager.setOnline(true);
  });

  onlineManager.setOnline(false);
  onlineManager.setOnline(true);

  await waitFor(() => {
    expect(readTries()).toBeGreaterThan(before);
  });
});

test('it keeps the page you are on while it reads the status again after a failed first read', async () => {
  const user = userEvent.setup();
  const streams = buildLiveStreams();
  const stub = buildStubNixie({ 'kernel.questions': [] });
  const gate = stub.hold('kernel.status');

  const rendered = render(
    <SignedInApp
      client={{ ...stub.nixie.client, follow: streams.clientFollow }}
      lock={buildStubLock().lock}
      modules={[]}
      now={() => 600_000}
      onSignedOut={() => {}}
      sessionID="session-1"
      sessionSignal={stub.nixie.sessionSignal}
      you={{ id: 'actor-you', label: 'You' }}
    />,
  );

  const link = await rendered.findByRole('link', { name: 'Approvals' });

  await user.click(link);

  gate.reject(new TypeError('Failed to fetch'));

  const page = await rendered.findByRole('heading', { name: 'Approvals' });

  const readTries = () => stub.calls.filter((call) => call.operation === 'kernel.status').length;
  const before = readTries();

  // the next read never ends
  stub.hold('kernel.status');

  streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({ eventKind: 'kernel.held' }),
  });

  await waitFor(() => {
    expect(readTries()).toBeGreaterThan(before);
    expect(rendered.queryByText(/nixie is out of reach/u)).toBeNull();
  });

  expect(page).toBeInTheDocument();
});

test('it pops up a card over a page that is not its own, and over one that fills the window', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'kernel.actors': [],
    'kernel.status': { holds: [], failing: [], leftOut: [], refusedPlaces: [] },
    'kernel.questions': [
      buildMockQuestion({ cause: [{ type: 'threads.thread', id: 'garden/walk-1' }] }),
    ],
  });

  const garden: WebModule<string> = {
    name: 'garden',
    nav: [{ label: 'Garden', to: '/garden' }],
    routes: (root: AnyRoute) => [
      createRoute({
        getParentRoute: () => root,
        path: '/garden',
        component: () => <Link to="/meadow">Fill the window</Link>,
      }),
      createRoute({
        getParentRoute: () => root,
        path: '/meadow',
        component: () => <p>Meadow over the whole window</p>,
      }),
    ],
    fullWindow: ['/meadow'],
    popsUpAnywhere: (threadID) => threadID === 'garden/walk-1',
  };

  const rendered = render(
    <SignedInApp
      client={{ ...stub.nixie.client, follow: buildLiveStreams().clientFollow }}
      lock={buildStubLock().lock}
      modules={[garden]}
      now={() => 600_000}
      onSignedOut={() => {}}
      sessionID="session-1"
      sessionSignal={stub.nixie.sessionSignal}
      you={{ id: 'actor-you', label: 'You' }}
    />,
  );

  const link = await rendered.findByRole('link', { name: 'Garden' });

  await user.click(link);

  const full = await rendered.findByRole('link', { name: 'Fill the window' });
  const over = await rendered.findByRole('complementary', { name: 'Approval' });

  const overPage = over.textContent;

  await user.click(full);
  await rendered.findByText('Meadow over the whole window');

  const overWindow = await rendered.findByRole('complementary', { name: 'Approval' });

  expect([overPage, overWindow.textContent]).toStrictEqual([
    expect.stringContaining('Water the tomato bed'),
    expect.stringContaining('Water the tomato bed'),
  ]);
});

test('it never pops up a card that came and was answered while you were on the page of approvals', async () => {
  const user = userEvent.setup();
  const streams = buildLiveStreams();
  const question = buildMockQuestion({ cause: [{ type: 'threads.thread', id: 'garden/walk-1' }] });

  const stub = buildStubNixie({
    'kernel.actors': [],
    'kernel.status': { holds: [], failing: [], leftOut: [], refusedPlaces: [] },
    'kernel.questions': [],
  });

  const garden: WebModule<string> = {
    name: 'garden',
    nav: [{ label: 'Garden', to: '/garden' }],
    routes: (root: AnyRoute) => [
      createRoute({
        getParentRoute: () => root,
        path: '/garden',
        component: () => <p>Every bed of the garden</p>,
      }),
    ],
    popsUpAnywhere: (threadID) => threadID === 'garden/walk-1',
  };

  const rendered = render(
    <SignedInApp
      client={{ ...stub.nixie.client, follow: streams.clientFollow }}
      lock={buildStubLock().lock}
      modules={[garden]}
      now={() => 600_000}
      onSignedOut={() => {}}
      sessionID="session-1"
      sessionSignal={stub.nixie.sessionSignal}
      you={{ id: 'actor-you', label: 'You' }}
    />,
  );

  const approvals = await rendered.findByRole('link', { name: 'Approvals' });

  await user.click(approvals);
  await rendered.findByText('Nothing waits for your approval');

  stub.updateValue('kernel.questions', [question]);

  streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({ eventKind: 'kernel.question-raised' }),
  });

  await rendered.findByRole('region', { name: 'Question garden.water' });

  stub.updateValue('kernel.questions', []);

  streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({ eventKind: 'kernel.question-answered' }),
  });

  await rendered.findByText(/This no longer waits for you\./u);
  await user.click(rendered.getByRole('link', { name: 'Garden' }));
  await rendered.findByText('Every bed of the garden');

  expect(rendered.queryByRole('complementary')).toBeNull();
});

test('it turns the buttons of a card on when the read behind a name fails once, while it tries again', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'kernel.actors': [],
    'kernel.status': { holds: [], failing: [], leftOut: [], refusedPlaces: [] },
    'kernel.questions': [buildMockQuestion({ cause: [{ type: 'garden.bed', id: 'bed-1' }] })],
  });

  const gate = stub.hold('threads.list-waits');

  const garden: WebModule<string> = {
    name: 'garden',
    subjects: {
      types: ['garden.bed'],
      name: async (_subject, read) => {
        const listed = await read('threads.list-waits', {});

        return `one of ${listed.length} beds`;
      },
    },
  };

  const rendered = render(
    <SignedInApp
      client={{ ...stub.nixie.client, follow: buildLiveStreams().clientFollow }}
      lock={buildStubLock().lock}
      modules={[garden]}
      now={() => 600_000}
      onSignedOut={() => {}}
      sessionID="session-1"
      sessionSignal={stub.nixie.sessionSignal}
      you={{ id: 'actor-you', label: 'You' }}
    />,
  );

  const link = await rendered.findByRole('link', { name: 'Approvals' });

  await user.click(link);

  const line = await rendered.findByRole('button', { name: 'Water the tomato bed' });

  await user.click(line);

  const approve = await rendered.findByRole('button', { name: 'Water' });

  const isOffWhileLoading = approve.hasAttribute('disabled');

  gate.reject(new TypeError('Failed to fetch'));

  await waitFor(() => {
    expect(approve).toBeEnabled();
  });

  expect(isOffWhileLoading).toBe(true);
});

test('it keeps the buttons of a card off when a live event cancels the read behind a name', async () => {
  const user = userEvent.setup();
  const streams = buildLiveStreams();

  const stub = buildStubNixie({
    'kernel.actors': [],
    'kernel.status': { holds: [], failing: [], leftOut: [], refusedPlaces: [] },
    'kernel.questions': [buildMockQuestion({ cause: [{ type: 'garden.bed', id: 'bed-1' }] })],
  });

  stub.hold('threads.list-waits');

  const garden: WebModule<string> = {
    name: 'garden',
    watches: [{ eventKindPrefix: 'garden.', operations: ['threads.list-waits'] }],
    subjects: {
      types: ['garden.bed'],
      name: async (_subject, read) => {
        const listed = await read('threads.list-waits', {});

        return `one of ${listed.length} beds`;
      },
    },
  };

  const rendered = render(
    <SignedInApp
      client={{ ...stub.nixie.client, follow: streams.clientFollow }}
      lock={buildStubLock().lock}
      modules={[garden]}
      now={() => 600_000}
      onSignedOut={() => {}}
      sessionID="session-1"
      sessionSignal={stub.nixie.sessionSignal}
      you={{ id: 'actor-you', label: 'You' }}
    />,
  );

  const link = await rendered.findByRole('link', { name: 'Approvals' });

  await user.click(link);

  const line = await rendered.findByRole('button', { name: 'Water the tomato bed' });

  await user.click(line);

  const approve = await rendered.findByRole('button', { name: 'Water' });

  const countReads = () =>
    stub.calls.filter((call) => call.operation === 'threads.list-waits').length;

  const before = countReads();

  streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({ eventKind: 'garden.watered' }),
  });

  await waitFor(() => {
    expect(countReads()).toBeGreaterThan(before);
  });

  expect(approve).toBeDisabled();
});

test('it clears the page once when nixie refuses the session on several calls', async () => {
  const user = userEvent.setup();
  const streams = buildLiveStreams();
  const onSignedOut = mock<(notice: string | null) => void>();
  const stub = buildStubNixie({});
  const status = stub.hold('kernel.status');

  streams.refuseNext(new ORPCError('UNAUTHORIZED'), 1);

  const rendered = render(
    <SignedInApp
      client={{ ...stub.nixie.client, follow: streams.clientFollow }}
      lock={buildStubLock().lock}
      modules={[]}
      now={() => 600_000}
      onSignedOut={onSignedOut}
      sessionID="session-1"
      sessionSignal={stub.nixie.sessionSignal}
      you={{ id: 'actor-you', label: 'You' }}
    />,
  );

  const link = await rendered.findByRole('link', { name: 'Approvals' });

  await user.click(link);

  await waitFor(() => {
    expect(stub.calls.map((call) => call.operation)).toContain('kernel.status');
    expect(onSignedOut).toHaveBeenCalledOnce();
  });

  status.reject(new ORPCError('UNAUTHORIZED'));

  // the page shows once the first read of the status has ended
  await rendered.findByRole('heading', { name: 'Approvals' });

  expect(onSignedOut.mock.calls).toStrictEqual([[expect.any(String)]]);
});

test.each([
  { page: 'Garden', heading: 'What grows now' },
  { page: 'Shed', heading: 'Every tool you own' },
  { page: 'Weather', heading: 'Rain this week' },
])('it shows the page $page of a distribution that lists three modules of its own', async (row) => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'kernel.questions': [],
    'kernel.status': { holds: [], failing: [], leftOut: [], refusedPlaces: [] },
  });

  const garden: WebModule<string> = {
    name: 'garden',
    nav: [{ label: 'Garden', to: '/garden' }],
    routes: (root: AnyRoute) => [
      createRoute({
        getParentRoute: () => root,
        path: '/garden',
        component: () => <h1>What grows now</h1>,
      }),
    ],
  };

  const shed: WebModule<string> = {
    name: 'shed',
    nav: [{ label: 'Shed', to: '/shed' }],
    routes: (root: AnyRoute) => [
      createRoute({
        getParentRoute: () => root,
        path: '/shed',
        component: () => <h1>Every tool you own</h1>,
      }),
    ],
  };

  const weather: WebModule<string> = {
    name: 'weather',
    nav: [{ label: 'Weather', to: '/weather' }],
    routes: (root: AnyRoute) => [
      createRoute({
        getParentRoute: () => root,
        path: '/weather',
        component: () => <h1>Rain this week</h1>,
      }),
    ],
  };

  const rendered = render(
    <SignedInApp
      client={{ ...stub.nixie.client, follow: buildLiveStreams().clientFollow }}
      lock={buildStubLock().lock}
      modules={[garden, shed, weather]}
      now={() => 600_000}
      onSignedOut={() => {}}
      sessionID="session-1"
      sessionSignal={stub.nixie.sessionSignal}
      you={{ id: 'actor-you', label: 'You' }}
    />,
  );

  const link = await rendered.findByRole('link', { name: row.page });

  await user.click(link);

  await expect(rendered.findByRole('heading', { name: row.heading })).resolves.toBeInTheDocument();
});

test('it opens Tinker for a module without an area in a grouped build', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'kernel.questions': [],
    'kernel.status': { holds: [], failing: [], leftOut: [], refusedPlaces: [] },
  });

  const rendered = render(
    <SignedInApp
      client={{ ...stub.nixie.client, follow: buildLiveStreams().clientFollow }}
      lock={buildStubLock().lock}
      modules={[
        { name: 'garden', area: 'Stuff', nav: [{ label: 'Garden', to: '/garden' }] },
        { name: 'shed', nav: [{ label: 'Shed', to: '/shed' }] },
      ]}
      now={() => 600_000}
      onSignedOut={() => {}}
      sessionID="session-1"
      sessionSignal={stub.nixie.sessionSignal}
      you={{ id: 'actor-you', label: 'You' }}
    />,
  );

  const tinker = await rendered.findByRole('link', { name: 'Tinker' });

  await user.click(tinker);
  await rendered.findByRole('searchbox', { name: 'Find a setting or service' });

  expect(rendered.container.querySelector('main a[href="/shed"]')).toHaveTextContent('Shed');
});

test('it marks the entry of a page in the navigation, on a page below it too', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'kernel.questions': [],
    'kernel.status': { holds: [], failing: [], leftOut: [], refusedPlaces: [] },
  });

  const garden: WebModule<string> = {
    name: 'garden',
    nav: [{ label: 'Garden', to: '/garden' }],
    routes: (root: AnyRoute) => [
      createRoute({
        getParentRoute: () => root,
        path: '/garden',
        component: () => <Link to="/garden/bed-1">The first bed</Link>,
      }),
      createRoute({
        getParentRoute: () => root,
        path: '/garden/$bedID',
        component: () => <p>Tomatoes</p>,
      }),
    ],
  };

  const rendered = render(
    <SignedInApp
      client={{ ...stub.nixie.client, follow: buildLiveStreams().clientFollow }}
      lock={buildStubLock().lock}
      modules={[garden]}
      now={() => 600_000}
      onSignedOut={() => {}}
      sessionID="session-1"
      sessionSignal={stub.nixie.sessionSignal}
      you={{ id: 'actor-you', label: 'You' }}
    />,
  );

  const link = await rendered.findByRole('link', { name: 'Garden' });

  await user.click(link);

  const bed = await rendered.findByRole('link', { name: 'The first bed' });

  await user.click(bed);
  await rendered.findByText('Tomatoes');

  expect(
    rendered.getAllByRole('link', { current: 'page' }).map((entry) => entry.textContent),
  ).toStrictEqual(['Garden']);
});

test('it says at the address of a page the session cannot use that it has no such page', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'kernel.questions': [],
    'kernel.status': { holds: [], failing: [], leftOut: [], refusedPlaces: [] },
  });

  const garden: WebModule<string> = {
    name: 'garden',
    nav: [{ label: 'Old link', to: '/orchard' }],
  };

  const rendered = render(
    <SignedInApp
      client={{ ...stub.nixie.client, follow: buildLiveStreams().clientFollow }}
      lock={buildStubLock().lock}
      modules={[garden]}
      now={() => 600_000}
      onSignedOut={() => {}}
      sessionID="session-1"
      sessionSignal={stub.nixie.sessionSignal}
      you={{ id: 'actor-you', label: 'You' }}
    />,
  );

  const link = await rendered.findByRole('link', { name: 'Old link' });

  await user.click(link);

  await expect(
    rendered.findByText('This browser has no page at this address.', { exact: false }),
  ).resolves.toBeInTheDocument();
});

test('it keeps the bar working when a module throws while it draws its page', async () => {
  const user = userEvent.setup();
  const logged = spyOn(console, 'error').mockImplementation(() => {});

  onTestFinished(() => {
    logged.mockRestore();
  });

  const stub = buildStubNixie({
    'kernel.questions': [],
    'kernel.status': { holds: [], failing: [], leftOut: [], refusedPlaces: [] },
  });

  const garden: WebModule<string> = {
    name: 'garden',
    nav: [{ label: 'Garden', to: '/garden' }],
    routes: (root: AnyRoute) => [
      createRoute({
        getParentRoute: () => root,
        path: '/garden',
        component: () => {
          throw new Error('the hose came off');
        },
      }),
    ],
  };

  const rendered = render(
    <SignedInApp
      client={{ ...stub.nixie.client, follow: buildLiveStreams().clientFollow }}
      lock={buildStubLock().lock}
      modules={[garden]}
      now={() => 600_000}
      onSignedOut={() => {}}
      sessionID="session-1"
      sessionSignal={stub.nixie.sessionSignal}
      you={{ id: 'actor-you', label: 'You' }}
    />,
  );

  const link = await rendered.findByRole('link', { name: 'Garden' });

  await user.click(link);
  await rendered.findByText('This page stopped working', { exact: false });
  await user.click(rendered.getByRole('link', { name: 'Approvals' }));

  await expect(rendered.findByRole('heading', { name: 'Approvals' })).resolves.toBeInTheDocument();
});

test('it keeps every other page working when the provider of a module throws', async () => {
  const user = userEvent.setup();
  const logged = spyOn(console, 'error').mockImplementation(() => {});

  onTestFinished(() => {
    logged.mockRestore();
  });

  const stub = buildStubNixie({
    'kernel.questions': [],
    'kernel.status': { holds: [], failing: [], leftOut: [], refusedPlaces: [] },
  });

  const garden: WebModule<string> = {
    name: 'garden',
    Provider: () => {
      throw new Error('the hose came off');
    },
  };

  const rendered = render(
    <SignedInApp
      client={{ ...stub.nixie.client, follow: buildLiveStreams().clientFollow }}
      lock={buildStubLock().lock}
      modules={[garden]}
      now={() => 600_000}
      onSignedOut={() => {}}
      sessionID="session-1"
      sessionSignal={stub.nixie.sessionSignal}
      you={{ id: 'actor-you', label: 'You' }}
    />,
  );

  const link = await rendered.findByRole('link', { name: 'Approvals' });

  await user.click(link);

  await expect(rendered.findByRole('heading', { name: 'Approvals' })).resolves.toBeInTheDocument();
});

test('it says how many messages nixie may not have before you sign out, and removes them with the session', async () => {
  const user = userEvent.setup();
  const onSignedOut = mock<(notice: string | null) => void>();

  // the test's browser has no database of files to clear
  const reported = spyOn(globalThis, 'reportError').mockImplementation(() => {});

  onTestFinished(() => {
    reported.mockRestore();
    globalThis.localStorage.clear();
  });

  globalThis.localStorage.setItem(
    'nixie.unsent.message.press-1',
    JSON.stringify({
      clientActionID: 'press-1',
      operation: 'conversation.post',
      text: 'Water the ferns.',
      sessionID: 'session-2',
      writtenAtMs: 600_000,
    }),
  );

  const stub = buildStubNixie({
    'kernel.questions': [],
    'kernel.status': { holds: [], failing: [], leftOut: [], refusedPlaces: [] },
  });

  const rendered = render(
    <SignedInApp
      client={{ ...stub.nixie.client, follow: buildLiveStreams().clientFollow }}
      lock={buildStubLock().lock}
      modules={[]}
      now={() => 600_000}
      onSignedOut={onSignedOut}
      sessionID="session-1"
      sessionSignal={stub.nixie.sessionSignal}
      you={{ id: 'actor-you', label: 'You' }}
    />,
  );

  const signOut = await rendered.findByRole('button', { name: 'Sign out' });

  await user.click(signOut);

  const asked = rendered.getByRole('dialog', { name: 'Sign out' });
  const text = asked.textContent;
  const before = onSignedOut.mock.calls.length;

  await user.click(rendered.getByRole('button', { name: 'Sign out and remove it' }));

  await waitFor(() => {
    expect(onSignedOut).toHaveBeenCalledOnce();
  });

  expect({ text, before, left: Object.keys(globalThis.localStorage) }).toStrictEqual({
    text: expect.stringContaining(
      'One message might not have reached Nixie. Signing out deletes the copy on this device.',
    ),
    before: 0,
    left: ['nixie.unsent.signed-out'],
  });
});

test('it keeps you signed in with your unsent messages when you choose to stay', async () => {
  const user = userEvent.setup();

  onTestFinished(() => {
    globalThis.localStorage.clear();
  });

  globalThis.localStorage.setItem(
    'nixie.unsent.message.press-1',
    JSON.stringify({
      clientActionID: 'press-1',
      operation: 'conversation.post',
      text: 'Water the ferns.',
      sessionID: 'session-2',
      writtenAtMs: 600_000,
    }),
  );

  const stub = buildStubNixie({
    'kernel.questions': [],
    'kernel.status': { holds: [], failing: [], leftOut: [], refusedPlaces: [] },
  });

  const rendered = render(
    <SignedInApp
      client={{ ...stub.nixie.client, follow: buildLiveStreams().clientFollow }}
      lock={buildStubLock().lock}
      modules={[]}
      now={() => 600_000}
      onSignedOut={() => {}}
      sessionID="session-1"
      sessionSignal={stub.nixie.sessionSignal}
      you={{ id: 'actor-you', label: 'You' }}
    />,
  );

  const signOut = await rendered.findByRole('button', { name: 'Sign out' });

  await user.click(signOut);
  await user.click(rendered.getByRole('button', { name: 'Stay signed in' }));

  expect({
    isAsking: rendered.queryByRole('dialog', { name: 'Sign out' }) !== null,
    kept: globalThis.localStorage.length,
  }).toStrictEqual({ isAsking: false, kept: 1 });
});

test('it takes no more words on the page while a sign-out is under way', async () => {
  const user = userEvent.setup();
  const answer = Promise.withResolvers<{ ended: string[] }>();

  // the test's browser has no database of files to clear
  const reported = spyOn(globalThis, 'reportError').mockImplementation(() => {});

  onTestFinished(() => {
    reported.mockRestore();
    globalThis.localStorage.clear();
  });

  const stub = buildStubNixie({
    'kernel.questions': [],
    'kernel.status': { holds: [], failing: [], leftOut: [], refusedPlaces: [] },
  });

  const client = stub.nixie.client;
  const session = { ...client.session, signOut: () => answer.promise };

  const rendered = render(
    <SignedInApp
      client={{ ...client, session, follow: buildLiveStreams().clientFollow }}
      lock={buildStubLock().lock}
      modules={[]}
      now={() => 600_000}
      onSignedOut={() => {}}
      sessionID="session-1"
      sessionSignal={stub.nixie.sessionSignal}
      you={{ id: 'actor-you', label: 'You' }}
    />,
  );

  const signOut = await rendered.findByRole('button', { name: 'Sign out' });

  const before = rendered.container.querySelector('[inert]');

  await user.click(signOut);
  await user.click(rendered.getByRole('button', { name: 'Sign out now' }));

  const during = rendered.container.querySelector('[inert]');

  answer.resolve({ ended: ['Laptop'] });

  expect({ before, isHeld: during !== null }).toStrictEqual({ before: null, isHeld: true });
});

test.each([
  {
    title: 'answers',
    end: (signingOut: PromiseWithResolvers<{ ended: string[] }>) => {
      signingOut.resolve({ ended: ['Laptop'] });
    },
  },
  {
    title: 'loses its answer',
    end: (signingOut: PromiseWithResolvers<{ ended: string[] }>) => {
      signingOut.reject(new TypeError('Failed to fetch'));
    },
  },
])(
  'it waits for your own sign-out after the live stream ends, and clears the page with no notice once it $title',
  async (row) => {
    const user = userEvent.setup();
    const streams = buildLiveStreams();

    // the test's browser has no database of files to clear
    const reported = spyOn(globalThis, 'reportError').mockImplementation(() => {});

    onTestFinished(() => {
      reported.mockRestore();
      globalThis.localStorage.clear();
    });

    const onSignedOut = mock<(notice: string | null) => void>();
    const stub = buildStubNixie({});
    const signingOut = Promise.withResolvers<{ ended: string[] }>();
    const signOut = mock(() => signingOut.promise);
    const client = stub.nixie.client;

    const rendered = render(
      <SignedInApp
        client={{
          ...client,
          follow: streams.clientFollow,
          session: { ...client.session, signOut },
        }}
        lock={buildStubLock().lock}
        modules={[]}
        now={() => 600_000}
        onSignedOut={onSignedOut}
        sessionID="session-1"
        sessionSignal={stub.nixie.sessionSignal}
        you={{ id: 'actor-you', label: 'You' }}
      />,
    );

    await waitFor(() => {
      expect(streams.opened).toHaveLength(1);
    });

    const button = await rendered.findByRole('button', { name: 'Sign out' });

    await user.click(button);
    await user.click(rendered.getByRole('button', { name: 'Sign out now' }));

    expect(signOut).toHaveBeenCalledOnce();
    streams.opened[0]?.fail(new ORPCError('UNAUTHORIZED'));

    await waitFor(() => {
      expect(streams.countOpen()).toBe(0);
    });

    const callsBefore = onSignedOut.mock.calls.length;

    row.end(signingOut);

    await waitFor(() => {
      expect(onSignedOut).toHaveBeenCalledOnce();
    });

    expect({ callsBefore, calls: onSignedOut.mock.calls }).toStrictEqual({
      callsBefore: 0,
      calls: [[null]],
    });
  },
);

test('it runs a lasting timer after a lock took the page down, and no other timer', async () => {
  const stub = buildStubNixie({
    'kernel.questions': [],
    'kernel.status': { holds: [], failing: [], leftOut: [], refusedPlaces: [] },
  });

  const garden: WebModule<'garden'> = {
    name: 'garden',
    Notice: () => {
      nixies.push(useNixieClient());

      return <p>The beds are dry.</p>;
    },
  };

  const nixies: NixieClient[] = [];
  const ran: string[] = [];

  const rendered = render(
    <SignedInApp
      client={{ ...stub.nixie.client, follow: buildLiveStreams().clientFollow }}
      lock={buildStubLock().lock}
      modules={[garden]}
      now={() => 600_000}
      onSignedOut={() => {}}
      sessionID="session-1"
      sessionSignal={stub.nixie.sessionSignal}
      you={{ id: 'actor-you', label: 'You' }}
    />,
  );

  await rendered.findByText('The beds are dry.');

  rendered.unmount();

  nixies[0]?.startTimer(() => {
    ran.push('page');
  }, 0);

  nixies[0]?.startLastingTimer(() => {
    ran.push('lasting');
  }, 0);

  await waitFor(() => {
    expect(ran).toStrictEqual(['lasting']);
  });
});

test('it shows the line of a module above every page', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'kernel.questions': [],
    'kernel.status': { holds: [], failing: [], leftOut: [], refusedPlaces: [] },
  });

  const garden: WebModule<'garden'> = { name: 'garden', Notice: () => <p>The beds are dry.</p> };

  const rendered = render(
    <SignedInApp
      client={{ ...stub.nixie.client, follow: buildLiveStreams().clientFollow }}
      lock={buildStubLock().lock}
      modules={[garden]}
      now={() => 600_000}
      onSignedOut={() => {}}
      sessionID="session-1"
      sessionSignal={stub.nixie.sessionSignal}
      you={{ id: 'actor-you', label: 'You' }}
    />,
  );

  const link = await rendered.findByRole('link', { name: 'Approvals' });

  await user.click(link);
  await rendered.findByRole('heading', { name: 'Approvals' });

  expect(rendered.getByText('The beds are dry.')).toBeInTheDocument();
});

test('it shows the line of a module again on the next page after it threw', async () => {
  const user = userEvent.setup();
  const logged = spyOn(console, 'error').mockImplementation(() => {});

  onTestFinished(() => {
    logged.mockRestore();
  });

  const stub = buildStubNixie({
    'kernel.questions': [],
    'kernel.status': { holds: [], failing: [], leftOut: [], refusedPlaces: [] },
  });

  const hose = { isOff: true };

  const garden: WebModule<'garden'> = {
    name: 'garden',
    Notice: () => {
      if (hose.isOff) {
        throw new Error('the hose came off');
      }

      return <p>The beds are dry.</p>;
    },
  };

  const rendered = render(
    <SignedInApp
      client={{ ...stub.nixie.client, follow: buildLiveStreams().clientFollow }}
      lock={buildStubLock().lock}
      modules={[garden]}
      now={() => 600_000}
      onSignedOut={() => {}}
      sessionID="session-1"
      sessionSignal={stub.nixie.sessionSignal}
      you={{ id: 'actor-you', label: 'You' }}
    />,
  );

  const link = await rendered.findByRole('link', { name: 'Approvals' });

  hose.isOff = false;

  await user.click(link);
  await rendered.findByRole('heading', { name: 'Approvals' });

  expect(rendered.getByText('The beds are dry.')).toBeInTheDocument();
});

test('it shows the line of a module under the pause', async () => {
  const stub = buildStubNixie({
    'kernel.questions': [],
    'kernel.status': {
      holds: [
        {
          subject: { type: 'kernel.everything', id: 'everything' },
          reason: 'kernel.paused',
          sinceMs: 1_800_000_000_000,
        },
      ],
      failing: [],
      leftOut: [],
      refusedPlaces: [],
    },
  });

  const garden: WebModule<'garden'> = { name: 'garden', Notice: () => <p>The beds are dry.</p> };

  const rendered = render(
    <SignedInApp
      client={{ ...stub.nixie.client, follow: buildLiveStreams().clientFollow }}
      lock={buildStubLock().lock}
      modules={[garden]}
      now={() => 600_000}
      onSignedOut={() => {}}
      sessionID="session-1"
      sessionSignal={stub.nixie.sessionSignal}
      you={{ id: 'actor-you', label: 'You' }}
    />,
  );

  await rendered.findByRole('region', { name: 'nixie is paused' });

  expect(rendered.container).toHaveTextContent(/nixie is paused since.*The beds are dry\./u);
});
