import { expect, test } from 'bun:test';
import { act, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { LiveProvider } from '../live/live-provider.tsx';
import { QuestionsPage } from '../questions/questions-page.tsx';
import { buildLiveStreams } from '../test-utils/build-live-streams.ts';
import { buildMockQuestion } from '../test-utils/build-mock-question.ts';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { buildStubPage } from '../test-utils/build-stub-page.ts';
import { buildStubTimer } from '../test-utils/build-stub-timer.ts';
import { renderWithRouter } from '../test-utils/render-with-router.tsx';
import { CatchUpNotice } from './catch-up-notice.tsx';

test('it says that the page catches up only from a second after you come back, in one element, while the buttons are off from the start', async () => {
  const page = buildStubPage();
  const streams = buildLiveStreams();
  const timer = buildStubTimer();
  const stub = buildStubNixie({ 'kernel.actors': [], 'kernel.questions': [buildMockQuestion()] });

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <CatchUpNotice />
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

  const card = await rendered.findByRole('button', { name: 'Water the tomato bed' });

  await userEvent.click(card);

  const water = await rendered.findByRole('button', { name: 'Water' });

  await waitFor(() => {
    expect(water).toBeEnabled();
  });

  const line = rendered.getByRole('status');
  const read = () => ({ line: line.textContent, isOff: water.hasAttribute('disabled') });

  const pass = (durationMs: number): void => {
    act(() => {
      timer.advance(durationMs);
    });
  };

  act(page.hide);
  pass(60_000);
  act(page.show);

  const onReturn = read();

  pass(999);

  const beforeSecond = read();

  pass(1);

  const afterSecond = read();

  await waitFor(() => {
    expect(streams.opened).toHaveLength(2);
  });

  streams.opened[1]?.push({ kind: 'opened', headSeq: 1, feedID: 'feed-1' });

  await waitFor(() => {
    expect(read()).toStrictEqual({ line: '', isOff: false });
  });

  expect({ onReturn, beforeSecond, afterSecond }).toStrictEqual({
    onReturn: { line: '', isOff: true },
    beforeSecond: { line: '', isOff: true },
    afterSecond: { line: 'Catching up…', isOff: true },
  });

  expect(rendered.getByRole('status')).toBe(line);
});
