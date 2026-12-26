import { expect, test } from 'bun:test';
import { buildStubTimer } from '../test-utils/build-stub-timer.ts';
import { readLockWarnings } from './read-lock-warnings.ts';

test('it gives what each module says a lock would end, and leaves out one that fails or has nothing', async () => {
  const warnings = await readLockWarnings(
    buildStubTimer(),
    [
      { name: 'radio', describeLock: () => Promise.resolve('The radio stops.') },
      { name: 'garden' },
      { name: 'pond', describeLock: () => Promise.resolve(null) },
      { name: 'shed', describeLock: () => Promise.reject(new Error('the shed is shut')) },
    ],
    () => Promise.reject(new Error('nothing to read')),
  );

  expect(warnings).toStrictEqual(['The radio stops.']);
});

test('it goes on without a module that takes too long', async () => {
  const timer = buildStubTimer();

  const reading = readLockWarnings(
    timer,
    [
      { name: 'slow', describeLock: () => new Promise(() => {}) },
      { name: 'radio', describeLock: () => Promise.resolve('The radio stops.') },
    ],
    () => Promise.reject(new Error('nothing to read')),
  );

  // the quick one has answered by then
  await new Promise((resolve) => {
    setImmediate(resolve);
  });

  timer.advance(2000);

  const warnings = await reading;

  expect(warnings).toStrictEqual(['The radio stops.']);
});
