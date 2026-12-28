import { expect, test } from 'bun:test';
import { notifyManager, useQueries, useQuery } from '@tanstack/react-query';
import { act, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { useState } from 'react';
import { buildOperationKey, buildOperationQuery } from '../act/build-operation-query.ts';
import { QuestionsPage } from '../questions/questions-page.tsx';
import { CatchUpNotice } from '../shell/catch-up-notice.tsx';
import { PauseBanner } from '../shell/pause-banner.tsx';
import { useSubjectNames } from '../subjects/use-subject-names.ts';
import { buildLiveStreams } from '../test-utils/build-live-streams.ts';
import { buildMockQuestion } from '../test-utils/build-mock-question.ts';
import { buildMockWireEvent } from '../test-utils/build-mock-wire-event.ts';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { buildStubPage } from '../test-utils/build-stub-page.ts';
import { buildStubTimer } from '../test-utils/build-stub-timer.ts';
import { renderWithRouter } from '../test-utils/render-with-router.tsx';
import { burstQuietMs } from './create-burst-gatherer.ts';
import { LiveProvider } from './live-provider.tsx';
import { useCatchingUp } from './use-catching-up.ts';

test('it still catches up when the end of your last answer replaces the read it waits for, until the new read ends', async () => {
  const user = userEvent.setup();
  const page = buildStubPage();
  const streams = buildLiveStreams();

  const stub = buildStubNixie({
    'kernel.actors': [],
    'kernel.questions': [
      buildMockQuestion(),
      buildMockQuestion({
        id: 'question-2',
        shortID: 'q2',
        choices: [{ choice: 'approve', label: 'Prune' }],
      }),
    ],
    'kernel.answer': {
      kind: 'answered',
      result: { kind: 'done', actionID: 'action-1', value: null },
    },
  });

  const answer = stub.hold('kernel.answer');

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <QuestionsPage />
    </LiveProvider>,
    {
      nixie: {
        ...stub.nixie,
        client: { ...stub.nixie.client, follow: streams.clientFollow },
        page: page.view,
      },
    },
  );

  const lines = await rendered.findAllByRole('button', { name: 'Water the tomato bed' });

  for (const line of lines) {
    await user.click(line);
  }

  const prune = await rendered.findByRole('button', { name: 'Prune' });

  await waitFor(() => {
    expect(prune).toBeEnabled();
  });

  await user.click(rendered.getByRole('button', { name: 'Water' }));

  act(page.hide);

  const isOffAtOnce = prune.hasAttribute('disabled');

  page.show();

  await waitFor(() => {
    expect(streams.opened).toHaveLength(2);
  });

  const countReads = () =>
    stub.calls.filter((call) => call.operation === 'kernel.questions').length;

  const before = countReads();

  stub.hold('kernel.questions');
  streams.opened[1]?.push({ kind: 'opened', headSeq: 1, feedID: 'feed-1' });

  await waitFor(() => {
    expect(countReads()).toBe(before + 1);
  });

  const replacement = stub.hold('kernel.questions');

  answer.resolve();

  await waitFor(() => {
    expect(countReads()).toBe(before + 2);
  });

  // The page draws what a read brought from this queue, and turns its buttons on from there too.
  await new Promise<void>((resolve) => {
    notifyManager.schedule(resolve);
  });

  const isOffBetween = prune.hasAttribute('disabled');

  replacement.resolve();

  await waitFor(() => {
    expect(prune).toBeEnabled();
  });

  expect({ isOffAtOnce, isOffBetween }).toStrictEqual({ isOffAtOnce: true, isOffBetween: true });
});

test('it keeps the buttons of an old approval off while the read of the approvals fails, and turns them on once a later try works, though the read of the status never ends', async () => {
  const page = buildStubPage();
  const streams = buildLiveStreams();
  const timer = buildStubTimer();

  const stub = buildStubNixie({
    'kernel.actors': [],
    'kernel.status': { holds: [], failing: [], leftOut: [], refusedPlaces: [] },
    'kernel.questions': [buildMockQuestion()],
  });

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <CatchUpNotice />
      <PauseBanner />
      <QuestionsPage />
    </LiveProvider>,
    {
      nixie: {
        ...stub.nixie,
        client: { ...stub.nixie.client, follow: streams.clientFollow },
        page: page.view,
        startTimer: timer.startTimer,
      },
    },
  );

  const line = await rendered.findByRole('button', { name: 'Water the tomato bed' });

  await userEvent.click(line);

  const water = await rendered.findByRole('button', { name: 'Water' });

  await rendered.findByRole('button', { name: 'Pause nixie' });

  await waitFor(() => {
    expect(water).toBeEnabled();
  });

  act(page.hide);

  stub.hold('kernel.status');

  const failing = stub.hold('kernel.questions');

  page.show();

  await waitFor(() => {
    expect(streams.opened).toHaveLength(2);
  });

  streams.opened[1]?.push({ kind: 'opened', headSeq: 1, feedID: 'feed-1' });
  failing.reject(new TypeError('Failed to fetch'));

  await rendered.findByText('What waits for you did not load.', { exact: false });

  // The page turns its buttons on from this queue.
  await new Promise<void>((resolve) => {
    notifyManager.schedule(resolve);
  });

  const isOffAfterFailure = water.hasAttribute('disabled');

  stub.release('kernel.questions');

  await waitFor(() => {
    timer.advance(1000);

    expect(water).toBeEnabled();
  });

  expect({
    isOffAfterFailure,
    line: rendered.queryByText('Catching up…'),
  }).toStrictEqual({ isOffAfterFailure: true, line: null });
});

test('it reads each watched list, and each name that comes from one, once for a burst of erases', async () => {
  const streams = buildLiveStreams();
  const timer = buildStubTimer();
  const names: string[] = [];

  const stub = buildStubNixie({
    'files.list': { files: [], next: null },
    'places.list': { places: [], total: 0, nextAfter: null },
  });

  const Lists = () => {
    useQueries({
      queries: [
        buildOperationQuery(stub.nixie, 'files.list', { limit: 30 }),
        buildOperationQuery(stub.nixie, 'places.list', {}),
      ],
    });

    return <p>{useSubjectNames([{ type: 'garden.bed', id: 'bed-1' }]).join('')}</p>;
  };

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <Lists />
    </LiveProvider>,
    {
      nixie: {
        ...stub.nixie,
        client: { ...stub.nixie.client, follow: streams.clientFollow },
        startTimer: timer.startTimer,
      },
      modules: [
        {
          name: 'garden',
          watches: [{ eventKindPrefix: 'events.erased', operations: ['files.list'] }],
          subjects: {
            types: ['garden.bed'],
            name: (subject) => {
              names.push(subject.id);

              return Promise.resolve(`the bed ${String(names.length)}`);
            },
          },
        },
        {
          name: 'shed',
          watches: [
            { eventKindPrefix: 'events.erased', operations: ['places.list'] },
            { eventKindPrefix: 'shed.', operations: ['places.list'] },
          ],
        },
      ],
    },
  );

  await rendered.findByText('the bed 1');

  await waitFor(() => {
    expect(stub.calls).toHaveLength(2);
  });

  for (let count = 0; count < 145; count += 1) {
    streams.opened[0]?.push({
      kind: 'event',
      event: buildMockWireEvent({ eventKind: 'events.erased' }),
    });
  }

  // An event that no burst holds back. Its read says that the page has heard the whole burst, and
  // stands for the read of the places after it.
  streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({ eventKind: 'shed.opened' }),
  });

  await waitFor(() => {
    expect(stub.calls).toHaveLength(3);
  });

  const duringBurst = stub.calls.slice(2).map((call) => call.operation);

  timer.advance(burstQuietMs);

  await rendered.findByText('the bed 2');

  expect({
    duringBurst,
    afterBurst: stub.calls.slice(3).map((call) => call.operation),
    names: names.length,
  }).toStrictEqual({
    duringBurst: ['places.list'],
    afterBurst: ['files.list'],
    names: 2,
  });
});

test('it drops a page’s own live read when another page takes it over during an erase', async () => {
  const streams = buildLiveStreams();
  const timer = buildStubTimer();
  const stub = buildStubNixie({});
  const operation = 'files.list';
  const next = Promise.withResolvers<string>();
  let answer = Promise.resolve('Old words');

  const Page = () => {
    const read = useQuery({
      queryKey: [...buildOperationKey(operation), 'page'],
      queryFn: () => answer,
      meta: { hasLiveReader: true },
      staleTime: Number.POSITIVE_INFINITY,
      gcTime: 0,
    });

    return <p>{read.data ?? 'Waiting for files'}</p>;
  };

  const Pages = () => {
    const catchingUp = useCatchingUp(operation);

    return <Page key={String(catchingUp)} />;
  };

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <Pages />
    </LiveProvider>,
    {
      nixie: {
        ...stub.nixie,
        client: { ...stub.nixie.client, follow: streams.clientFollow },
        startTimer: timer.startTimer,
      },
      modules: [
        {
          name: 'garden',
          watches: [{ eventKindPrefix: 'events.erased', operations: ['files.list'] }],
        },
      ],
    },
  );

  await rendered.findByText('Old words');

  answer = next.promise;

  streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({ eventKind: 'events.erased' }),
  });

  const waiting = await rendered.findByText('Waiting for files');

  expect(waiting).toBeVisible();
});

test('it refreshes the visible thread while a read of the previous thread is still pending', async () => {
  const streams = buildLiveStreams();
  const timer = buildStubTimer();
  const stub = buildStubNixie({ 'agent.turns': [] });
  const user = userEvent.setup();
  const held = stub.hold('agent.turns');

  const Thread = () => {
    const [threadID, setThreadID] = useState('first');

    const turns = useQuery(
      buildOperationQuery(stub.nixie, 'agent.turns', { threadID, sinceMs: 0 }),
    );

    return (
      <button
        type="button"
        onClick={() => {
          setThreadID('second');
        }}
      >
        {turns.isSuccess ? 'Current' : 'Next'}
      </button>
    );
  };

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <Thread />
    </LiveProvider>,
    {
      nixie: {
        ...stub.nixie,
        client: { ...stub.nixie.client, follow: streams.clientFollow },
        startTimer: timer.startTimer,
      },
      modules: [
        {
          name: 'garden',
          watches: [{ eventKindPrefix: 'agent.', operations: ['agent.turns'], batch: true }],
        },
      ],
    },
  );

  const next = await rendered.findByRole('button', { name: 'Next' });

  await waitFor(() => {
    expect(stub.calls).toHaveLength(1);
  });

  stub.release('agent.turns');

  await user.click(next);
  await rendered.findByRole('button', { name: 'Current' });

  streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({ eventKind: 'agent.turn-ended' }),
  });

  await waitFor(() => {
    timer.advance(burstQuietMs);

    expect(stub.calls.map((call) => call.input)).toStrictEqual([
      { threadID: 'first', sinceMs: 0 },
      { threadID: 'second', sinceMs: 0 },
      { threadID: 'second', sinceMs: 0 },
    ]);
  });

  held.resolve();
});

test('it reads the activity again for an action, and never for an event that no action wrote', async () => {
  const streams = buildLiveStreams();
  const timer = buildStubTimer();

  const stub = buildStubNixie({
    'kernel.activity': {
      records: [],
      nextAfterSeq: 1,
      nextBeforeSeq: null,
      hasMore: false,
      isStoppedEarly: false,
    },
    'places.list': { places: [], total: 0, nextAfter: null },
  });

  const Lists = () => {
    useQueries({
      queries: [
        buildOperationQuery(stub.nixie, 'kernel.activity', {}),
        buildOperationQuery(stub.nixie, 'places.list', {}),
      ],
    });

    return null;
  };

  renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <Lists />
    </LiveProvider>,
    {
      nixie: {
        ...stub.nixie,
        client: { ...stub.nixie.client, follow: streams.clientFollow },
        startTimer: timer.startTimer,
      },
      modules: [
        { name: 'shed', watches: [{ eventKindPrefix: 'shed.', operations: ['places.list'] }] },
      ],
    },
  );

  const countReads = (operation: string) =>
    stub.calls.filter((call) => call.operation === operation).length;

  await waitFor(() => {
    expect(stub.calls).toHaveLength(2);
  });

  // The read of the places says that the page has heard the event.
  streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({ eventKind: 'shed.opened' }),
  });

  await waitFor(() => {
    expect(countReads('places.list')).toBe(2);
  });

  timer.advance(1000);

  const afterShed = countReads('kernel.activity');

  streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({ eventKind: 'kernel.action-settled' }),
  });

  await waitFor(() => {
    timer.advance(1000);

    expect(countReads('kernel.activity')).toBeGreaterThan(afterShed);
  });

  expect({ afterShed, afterAction: countReads('kernel.activity') }).toStrictEqual({
    afterShed: 1,
    afterAction: 2,
  });
});
