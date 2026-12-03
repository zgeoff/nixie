import { expect, test } from 'bun:test';
import { waitForLogIndex } from './wait-for-log-index';

test('it resolves once the word half is ready', async () => {
  const state = { isReady: false };

  setTimeout(() => {
    state.isReady = true;
  }, 30);

  const outcome = waitForLogIndex(
    { isReady: () => state.isReady, isMeaningReady: () => false },
    'words',
  );

  await expect(outcome).toResolve();
});

test('it waits on the meaning half, not the word half', async () => {
  const state = { isMeaningReady: false };

  setTimeout(() => {
    state.isMeaningReady = true;
  }, 30);

  const outcome = waitForLogIndex(
    { isReady: () => false, isMeaningReady: () => state.isMeaningReady },
    'meaning',
  );

  await expect(outcome).toResolve();
});
