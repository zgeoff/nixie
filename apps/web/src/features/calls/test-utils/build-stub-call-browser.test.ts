import { expect, test } from 'bun:test';
import { buildStubCallBrowser } from './build-stub-call-browser.ts';

test('it records what the call plays and what it tells the sound', async () => {
  const stub = buildStubCallBrowser();

  const bytes = new ArrayBuffer(2);

  const audio = await stub.browser.openAudio(
    { getTracks: () => [] },
    { onFrame: () => {}, onSignal: () => {}, onEvent: () => {}, onFailed: () => {} },
    new AbortController().signal,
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
  const stub = buildStubCallBrowser();

  stub.breakAudio();

  await expect(
    stub.browser.openAudio(
      { getTracks: () => [] },
      { onFrame: () => {}, onSignal: () => {}, onEvent: () => {}, onFailed: () => {} },
      new AbortController().signal,
    ),
  ).rejects.toThrow();
});

test('it holds the sound back until its gate opens', async () => {
  const stub = buildStubCallBrowser();
  const other = buildStubCallBrowser();
  const gate = stub.holdAudio();
  const order: string[] = [];
  const handlers = { onFrame: () => {}, onSignal: () => {}, onEvent: () => {}, onFailed: () => {} };

  const open = async (from: typeof stub, name: string) => {
    await from.browser.openAudio({ getTracks: () => [] }, handlers, new AbortController().signal);

    order.push(name);
  };

  const held = open(stub, 'held');

  await open(other, 'not held');

  gate.resolve(undefined);

  await held;

  expect(order).toStrictEqual(['not held', 'held']);
});

test('it gives up sound that is held once the signal aborts', async () => {
  const stub = buildStubCallBrowser();

  const late = new AbortController();

  stub.holdAudio();

  const opening = stub.browser.openAudio(
    { getTracks: () => [] },
    { onFrame: () => {}, onSignal: () => {}, onEvent: () => {}, onFailed: () => {} },
    late.signal,
  );

  late.abort();

  await expect(opening).rejects.toThrow();
});

test('it says whether a tone plays', () => {
  const stub = buildStubCallBrowser();
  const stop = stub.browser.startTone();
  const whileOn = stub.isTonePlaying();

  stop();

  expect({ whileOn, after: stub.isTonePlaying() }).toStrictEqual({ whileOn: true, after: false });
});
