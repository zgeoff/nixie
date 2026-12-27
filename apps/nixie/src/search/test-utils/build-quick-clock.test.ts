import { expect, test } from 'bun:test';
import { getEventListeners } from 'node:events';
import { buildQuickClock } from './build-quick-clock.ts';

test('it shortens a wait between worker rounds', async () => {
  const quick = buildQuickClock();
  const startedAtMs = Date.now();

  await quick.clock.sleep(1000, new AbortController().signal);

  expect(Date.now() - startedAtMs).toBeLessThan(500);
});

test('it waits the whole of a short wait once the stop begins, as the rest of a stop budget is', async () => {
  const quick = buildQuickClock();

  quick.startRealTime();

  const startedAtMs = Date.now();

  await quick.clock.sleep(250, new AbortController().signal);

  expect(Date.now() - startedAtMs).toBeGreaterThanOrEqual(240);
});

test('it ends a wait at once when its signal has aborted, even once the stop begins', async () => {
  const quick = buildQuickClock();

  const controller = new AbortController();

  quick.startRealTime();
  controller.abort();

  const startedAtMs = Date.now();

  await quick.clock.sleep(1000, controller.signal);

  expect(Date.now() - startedAtMs).toBeLessThan(500);
});

test('it releases each abort listener when sleeps finish on a shared signal', async () => {
  const clock = buildQuickClock().clock;

  const controller = new AbortController();

  await clock.sleep(1000, controller.signal);
  await clock.sleep(1000, controller.signal);

  expect(getEventListeners(controller.signal, 'abort')).toBeEmpty();
});

test('it releases the listener when an abort ends a real wait', async () => {
  const quick = buildQuickClock();

  const controller = new AbortController();

  quick.startRealTime();

  const slept = quick.clock.sleep(60_000, controller.signal);

  controller.abort();

  await slept;

  expect(getEventListeners(controller.signal, 'abort')).toBeEmpty();
});
