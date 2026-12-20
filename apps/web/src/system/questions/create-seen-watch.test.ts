import { expect, mock, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import { buildStubTimer } from '../test-utils/build-stub-timer.ts';
import { createSeenWatch } from './create-seen-watch.ts';

test('it reports a card once after it stays on screen for 2 seconds', async () => {
  const timer = buildStubTimer();
  const writeSeen = mock(() => Promise.resolve());
  const onDone = mock(() => {});
  const watch = createSeenWatch({ startTimer: timer.startTimer, writeSeen, onDone });

  watch.setOnScreen(true);
  timer.advance(2000);

  await waitFor(() => {
    expect(onDone).toHaveBeenCalledOnce();
  });

  watch.setOnScreen(false);
  watch.setOnScreen(true);
  timer.advance(5000);

  expect(writeSeen).toHaveBeenCalledOnce();
});

test('it reports nothing for a card scrolled past within 2 seconds', () => {
  const timer = buildStubTimer();
  const writeSeen = mock(() => Promise.resolve());
  const watch = createSeenWatch({ startTimer: timer.startTimer, writeSeen, onDone: () => {} });

  watch.setOnScreen(true);
  timer.advance(1999);
  watch.setOnScreen(false);
  timer.advance(5000);

  expect(writeSeen).not.toHaveBeenCalled();
});

test('it reports nothing while the tab is hidden', () => {
  const timer = buildStubTimer();
  const writeSeen = mock(() => Promise.resolve());
  const watch = createSeenWatch({ startTimer: timer.startTimer, writeSeen, onDone: () => {} });

  watch.setVisible(false);
  watch.setOnScreen(true);
  timer.advance(5000);

  expect(writeSeen).not.toHaveBeenCalled();
});

test('it reports again the next time the card shows after a report fails', async () => {
  const timer = buildStubTimer();
  const writeSeen = mock(() => Promise.reject(new Error('offline')));
  const watch = createSeenWatch({ startTimer: timer.startTimer, writeSeen, onDone: () => {} });

  watch.setOnScreen(true);
  timer.advance(2000);

  await waitFor(() => {
    expect(writeSeen).toHaveBeenCalledOnce();
  });

  watch.setOnScreen(false);
  watch.setOnScreen(true);
  timer.advance(2000);

  expect(writeSeen).toHaveBeenCalledTimes(2);
});
