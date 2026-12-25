import { expect, test } from 'bun:test';
import { notifyManager } from '@tanstack/react-query';
import { act, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { QuestionsPage } from '../questions/questions-page.tsx';
import { CatchUpNotice } from '../shell/catch-up-notice.tsx';
import { PauseBanner } from '../shell/pause-banner.tsx';
import { buildLiveStreams } from '../test-utils/build-live-streams.ts';
import { buildMockQuestion } from '../test-utils/build-mock-question.ts';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { buildStubPage } from '../test-utils/build-stub-page.ts';
import { buildStubTimer } from '../test-utils/build-stub-timer.ts';
import { renderWithRouter } from '../test-utils/render-with-router.tsx';
import { LiveProvider } from './live-provider.tsx';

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
