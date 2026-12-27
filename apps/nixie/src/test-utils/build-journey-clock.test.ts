import { expect, onTestFinished, test } from 'bun:test';
import { getEventListeners } from 'node:events';
import { waitFor } from '@zgeoff/testing';
import { buildJourneyClock } from './build-journey-clock.ts';

test('it starts at the given time and runs at real speed', () => {
  const clock = buildJourneyClock(Date.UTC(2026, 11, 16, 12));

  expect(clock.now()).toBeWithin(Date.UTC(2026, 11, 16, 12), Date.UTC(2026, 11, 16, 12) + 1000);
});

test('it moves the time forward by what advance skips', () => {
  const clock = buildJourneyClock(Date.UTC(2026, 11, 16, 12));

  clock.advance(3_600_000);

  expect(clock.now()).toBeWithin(Date.UTC(2026, 11, 16, 13), Date.UTC(2026, 11, 16, 13) + 1000);
});

test('it fires a timer an advance passes, and not one it leaves in the future', async () => {
  const clock = buildJourneyClock(Date.UTC(2026, 11, 16, 12));
  const fired: string[] = [];

  clock.schedule(() => {
    fired.push('in an hour');
  }, 3_600_000);

  onTestFinished(
    clock.schedule(() => {
      fired.push('in a day');
    }, 86_400_000),
  );

  clock.advance(7_200_000);

  await waitFor(() => {
    expect(fired).toStrictEqual(['in an hour']);
  });
});

test('it never fires a timer whose cancel ran before an advance passed it', async () => {
  const clock = buildJourneyClock(Date.UTC(2026, 11, 16, 12));
  const fired: string[] = [];

  const cancel = clock.schedule(() => {
    fired.push('cancelled');
  }, 3_600_000);

  clock.schedule(() => {
    fired.push('kept');
  }, 3_600_000);

  cancel();

  clock.advance(7_200_000);

  await waitFor(() => {
    expect(fired).toStrictEqual(['kept']);
  });
});

test('it ends a sleep at once when its signal aborts', async () => {
  const clock = buildJourneyClock(Date.UTC(2026, 11, 16, 12));

  const abort = new AbortController();

  const slept = clock.sleep(86_400_000, abort.signal);

  abort.abort();

  await expect(slept).toResolve();
});

test('it keeps a timer longer than setTimeout allows pending after a nearer timer fires', async () => {
  const clock = buildJourneyClock(Date.UTC(2026, 11, 16, 12));
  const fired: string[] = [];

  const cancelFar = clock.schedule(() => {
    fired.push('in ninety days');
  }, 90 * 86_400_000);

  onTestFinished(cancelFar);

  const cancelNear = clock.schedule(() => {
    fired.push('in 50 ms');
  }, 50);

  onTestFinished(cancelNear);

  await waitFor(() => {
    expect(fired).toStrictEqual(['in 50 ms']);
  });
});

test('it releases each abort listener when sleeps finish on a shared signal', async () => {
  const clock = buildJourneyClock(0);

  const controller = new AbortController();

  const first = clock.sleep(86_400_000, controller.signal);

  clock.advance(86_400_000);

  await first;

  const second = clock.sleep(86_400_000, controller.signal);

  clock.advance(86_400_000);

  await second;

  expect(getEventListeners(controller.signal, 'abort')).toBeEmpty();
});

test('it skips a sleep when the signal has already aborted', async () => {
  const clock = buildJourneyClock(0);

  const controller = new AbortController();

  controller.abort();

  const slept = clock.sleep(86_400_000, controller.signal);

  onTestFinished(() => {
    clock.advance(86_400_000);
  });

  await expect(slept).toResolve();
});
