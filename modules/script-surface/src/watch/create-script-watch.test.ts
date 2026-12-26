import { expect, test } from 'bun:test';
import { waitForQuiet } from '@heynixie/kernel/test-utils';
import { createScriptWatch } from './create-script-watch.ts';

test('it tells a script by its starter, and by no script that began before the turn asked', () => {
  const watch = createScriptWatch();

  watch.addStarting('home', 100);

  const claims = [
    { scriptID: 'script-1', starterID: 'home', startedAtMs: 100 },
    { scriptID: 'script-2', starterID: 'home', startedAtMs: 99 },
    { scriptID: 'script-3', starterID: 'shed', startedAtMs: 100 },
  ].map((script) => watch.claim(script));

  expect(claims).toStrictEqual([true, false, false]);
});

test('it lets nobody claim a script once the turn that asked has gone', () => {
  const watch = createScriptWatch();
  const starting = watch.addStarting('home', 100);
  const wait = watch.openWait('script-1');

  starting.close();
  wait.close();

  expect(watch.claim({ scriptID: 'script-1', starterID: 'home', startedAtMs: 100 })).toBeFalse();
});

test('it ends a wait as its turn is interrupted', async () => {
  const watch = createScriptWatch();
  const wait = watch.openWait('script-1');

  await expect(wait.settled(AbortSignal.abort())).resolves.toBeUndefined();
});

test('it keeps an interrupted turn until the end that counts on it is stored', async () => {
  const watch = createScriptWatch();
  const wait = watch.openWait('script-1');
  const order: string[] = [];

  watch.claim({ scriptID: 'script-1', starterID: 'home', startedAtMs: 100 });

  const goOn = async () => {
    await wait.settled(AbortSignal.abort());

    order.push('turn went on');
  };

  const waited = goOn();

  await waitForQuiet();

  order.push('end stored');
  watch.settle('script-1');

  await waited;

  expect(order).toStrictEqual(['end stored', 'turn went on']);
});

test('it tells a step under way that its script was stopped', () => {
  const watch = createScriptWatch();
  const stopping = watch.openStopping('script-1');
  const other = watch.openStopping('script-2');

  void watch.addStop('script-1', new AbortController().signal);
  expect([stopping.signal.aborted, other.signal.aborted]).toStrictEqual([true, false]);
});

test('it tells a step that opens after its script was stopped', () => {
  const watch = createScriptWatch();

  void watch.addStop('script-1', new AbortController().signal);
  expect(watch.openStopping('script-1').signal.aborted).toBeTrue();
});

test('it keeps whoever asked for a stop until the stop is stored', async () => {
  const watch = createScriptWatch();
  const order: string[] = [];

  const goOn = async () => {
    await watch.addStop('script-1', new AbortController().signal);

    order.push('turn went on');
  };

  const waited = goOn();

  await waitForQuiet();

  order.push('stop stored');
  watch.removeStop('script-1');

  await waited;

  expect(order).toStrictEqual(['stop stored', 'turn went on']);
});

test('it keeps nobody waiting for a stop once nixie itself stops', async () => {
  const watch = createScriptWatch();

  await expect(watch.addStop('script-1', AbortSignal.abort())).resolves.toBeUndefined();
});
