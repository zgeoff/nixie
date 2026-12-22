import { expect, test } from 'bun:test';
import { createStartWait } from './create-start-wait.ts';

test('it fails the wait when a start under way fails', async () => {
  const gate = Promise.withResolvers<string>();
  const wait = createStartWait(() => gate.promise);
  const waiting = wait.waitForEnd();

  gate.reject(new Error('the gate stayed shut'));

  await expect(waiting).rejects.toThrow('the gate stayed shut');
});

test('it waits until a start under way ends', async () => {
  const gate = Promise.withResolvers<string>();
  const wait = createStartWait(() => gate.promise);
  const seen: string[] = [];

  const waiting = (async () => {
    await wait.waitForEnd();

    seen.push('waited');
  })();

  seen.push('open');
  gate.resolve('open');

  await waiting;

  expect(seen).toStrictEqual(['open', 'waited']);
});

test('it leaves a start that failed before the wait to the test', async () => {
  const wait = createStartWait(() => Promise.reject(new Error('the gate stayed shut')));

  await Promise.allSettled([wait.started]);

  const waiting = wait.waitForEnd();

  await expect(waiting).resolves.toBeUndefined();
});
