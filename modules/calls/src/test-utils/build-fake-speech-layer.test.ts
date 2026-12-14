import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { buildFakeSpeechLayer } from './build-fake-speech-layer';

test('#buildFakeSpeechLayer streams the events emitted during a held close, then ends the stream', async () => {
  const speech = buildFakeSpeechLayer();

  const opened = await speech.open({ instructions: 'prompt', voice: 'eve' });

  invariant('sessionID' in opened, 'the fake layer opens the session');

  const release = speech.holdNextClose();
  const closing = speech.close(opened.sessionID);

  speech.emit(opened.sessionID, { kind: 'spoke', text: 'Bye now.', heardChars: 8 });

  release();

  await closing;

  const events = await Array.fromAsync(speech.events(opened.sessionID));

  expect(events).toStrictEqual([{ kind: 'spoke', text: 'Bye now.', heardChars: 8 }]);
});
