import { expect, test } from 'bun:test';
import { buildStubTimer } from '../../../system/test-utils/build-stub-timer.ts';
import { buildStubCallBrowser } from './build-stub-call-browser.ts';

test('it records what the call plays and what it tells the sound', async () => {
  const stub = buildStubCallBrowser(buildStubTimer().startTimer);

  const bytes = new ArrayBuffer(2);

  const audio = await stub.browser.openAudio(
    { getTracks: () => [] },
    { onFrame: () => {}, onSignal: () => {}, onEvent: () => {}, onFailed: () => {} },
  );

  audio.play(bytes);
  audio.signal('ready');
  audio.reset();
  audio.setMuted(true);
  audio.close();

  const [opened] = stub.audios;

  expect({
    played: opened?.played,
    heard: opened?.heard,
    isMuted: opened?.isMuted(),
    isClosed: opened?.isClosed(),
  }).toStrictEqual({ played: [bytes], heard: ['ready', 'reset'], isMuted: true, isClosed: true });
});

test('it opens no sound once it is broken', async () => {
  const stub = buildStubCallBrowser(buildStubTimer().startTimer);

  stub.breakAudio();

  await expect(
    stub.browser.openAudio(
      { getTracks: () => [] },
      { onFrame: () => {}, onSignal: () => {}, onEvent: () => {}, onFailed: () => {} },
    ),
  ).rejects.toThrow();
});

test('it says whether a tone plays', () => {
  const stub = buildStubCallBrowser(buildStubTimer().startTimer);
  const stop = stub.browser.startTone();
  const whileOn = stub.isTonePlaying();

  stop();

  expect({ whileOn, after: stub.isTonePlaying() }).toStrictEqual({ whileOn: true, after: false });
});
