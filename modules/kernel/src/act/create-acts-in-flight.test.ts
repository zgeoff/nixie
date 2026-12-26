import { expect, test } from 'bun:test';
import { createActsInFlight } from './create-acts-in-flight.ts';

test('#waitUntilIdle resolves at once when nothing is under way', async () => {
  const acts = createActsInFlight();

  await expect(acts.waitUntilIdle()).resolves.toBeUndefined();
});

test('#waitUntilIdle waits for work that began during the wait', async () => {
  const acts = createActsInFlight();
  const first = Promise.withResolvers<string>();
  const second = Promise.withResolvers<string>();
  const ended: string[] = [];

  void acts.track(first.promise);

  const waiting = (async () => {
    await acts.waitUntilIdle();

    ended.push('idle');
  })();

  const tracked = acts.track(second.promise);

  first.resolve('dug');

  await first.promise;

  ended.push('second ends');
  second.resolve('raked');

  const result = await tracked;

  await waiting;

  expect({ result, ended }).toStrictEqual({ result: 'raked', ended: ['second ends', 'idle'] });
});

test('#waitUntilIdle resolves after work that rejects, which its caller still hears', async () => {
  const acts = createActsInFlight();
  const tracked = acts.track(Promise.reject(new Error('the spade broke')));

  await expect(tracked).rejects.toThrow('the spade broke');
  await expect(acts.waitUntilIdle()).resolves.toBeUndefined();
});
