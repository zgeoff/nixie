import { expect, test } from 'bun:test';
import type { SpeechEvent } from '@heynixie/calls';
import { ignoreRejection } from '@zgeoff/std';
import { z } from 'zod';
import { buildGrokSpeech } from './build-grok-speech';

test('#buildGrokSpeech a direct spoken answer streams before the transcript without handing the turn to another model', async () => {
  const sent: string[] = [];

  const input = new TransformStream<string, string>();

  const stream = input.writable.getWriter();
  const emit = (event: object) => stream.write(JSON.stringify(event));

  const speech = buildGrokSpeech({
    openSocket: () =>
      Promise.resolve({
        send: (text) => sent.push(text),
        close: () => {
          ignoreRejection(stream.close(), 'a stream that is closed already needs no close');
        },
        messages: input.readable,
      }),
  });

  const opening = speech.open({ voice: 'eve', instructions: 'Speak briefly.' });

  await emit({ type: 'session.updated' });

  const result = await opening;

  if ('error' in result) {
    throw new Error(result.error);
  }

  const events: SpeechEvent[] = [];

  const watching = (async () => {
    for await (const event of speech.events(result.sessionID)) {
      events.push(event);
    }
  })();

  const finished = Promise.withResolvers<void>();
  const audio: (string | Uint8Array)[] = [];

  const device = speech.attach(result.sessionID, {
    send: (value) => {
      audio.push(value);

      if (value === 'finished:1') {
        finished.resolve();
      }
    },
    close: () => {},
  });

  if (!device) {
    throw new Error('missing device');
  }

  device.receive(new Uint8Array(960));

  await emit({
    type: 'conversation.item.input_audio_transcription.completed',
    item_id: 'u1',
    transcript: 'Which day follows Monday?',
  });

  await emit({ type: 'response.created', response: { id: 'a1' } });
  await emit({ type: 'response.output_audio.delta', response_id: 'a1', delta: 'AQI=' });

  await emit({
    type: 'response.output_audio_transcript.done',
    response_id: 'a1',
    transcript: 'Tuesday.',
  });

  expect(audio.filter((value) => typeof value !== 'string')).toStrictEqual([
    new Uint8Array([1, 2]),
  ]);

  await emit({ type: 'response.done', response: { id: 'a1', status: 'completed' } });
  await stream.ready;
  await finished.promise;

  device.receive('drained:0');

  expect(
    sent
      .map((value) => z.object({ type: z.string() }).parse(JSON.parse(value)).type)
      .filter((value) => value === 'session.update'),
  ).toHaveLength(2);

  device.receive('drained:1');

  await emit({ type: 'response.created', response: { id: 'a2' } });
  await emit({ type: 'response.output_audio.delta', response_id: 'a2', delta: 'AQI=' });

  await emit({
    type: 'response.output_audio_transcript.done',
    response_id: 'a2',
    transcript: 'Next.',
  });

  device.receive('overlap');

  await emit({ type: 'error', error: { code: 'cancel_failed' } });
  await emit({ type: 'input_audio_buffer.cleared' });
  await emit({ type: 'input_audio_buffer.speech_started', item_id: 'fresh' });

  for (const item of ['abandoned', 'fresh']) {
    await emit({
      type: 'conversation.item.input_audio_transcription.completed',
      item_id: item,
      transcript: item,
    });
  }

  await emit({ type: 'input_audio_buffer.committed', item_id: 'fresh' });

  await speech.close(result.sessionID);

  await watching;

  expect(
    events
      .filter((event) => event.kind === 'heard' || event.kind === 'spoke')
      .map((event) => event.text),
  ).toStrictEqual(['Which day follows Monday?', 'Tuesday.', 'Next.', 'fresh']);

  expect(events.some((event) => event.kind === 'requests')).toBeFalse();

  expect(sent.map((text) => z.object({ type: z.string() }).parse(JSON.parse(text)).type)).toContain(
    'input_audio_buffer.append',
  );
});

async function setupTest() {
  const input = new TransformStream<string, string>();

  const stream = input.writable.getWriter();
  const socketClosed = Promise.withResolvers<void>();

  const speech = buildGrokSpeech({
    openSocket: () =>
      Promise.resolve({ send: () => {}, close: socketClosed.resolve, messages: input.readable }),
  });

  const opening = speech.open({ voice: 'eve', instructions: 'Speak briefly.' });

  await stream.write(JSON.stringify({ type: 'session.updated' }));

  const result = await opening;

  const opened = z.object({ sessionID: z.string() }).parse(result);

  return {
    stream,
    socketClosed: socketClosed.promise,
    readEvents: () => Array.fromAsync(speech.events(opened.sessionID)),
    close: () => speech.close(opened.sessionID),
  };
}

test('it says which part of an event it could not read when that drops the call', async () => {
  const ctx = await setupTest();

  const reading = ctx.readEvents();

  await ctx.stream.write(JSON.stringify({ type: 'response.output_audio.delta', delta: null }));

  const events = await reading;

  expect(events).toStrictEqual([
    { kind: 'dropped', reason: 'the provider sent an event with an unreadable delta' },
  ]);
});

test('it says why a session dropped before anyone read its events', async () => {
  const ctx = await setupTest();

  await ctx.stream.write(JSON.stringify({ type: 'response.output_audio.delta', delta: null }));

  await ctx.socketClosed;

  const events = await ctx.readEvents();

  expect(events).toStrictEqual([
    { kind: 'dropped', reason: 'the provider sent an event with an unreadable delta' },
  ]);
});

test('it says that a session it was asked to close had already ended', async () => {
  const ctx = await setupTest();

  await ctx.close();

  const events = await ctx.readEvents();

  expect(events).toStrictEqual([{ kind: 'dropped', reason: 'the session had already ended' }]);
});

test.each([
  {
    form: 'text that is not JSON',
    text: 'lanterns by the harbour',
    reason: 'the provider sent text that is not JSON',
  },
  {
    form: 'JSON that is no event',
    text: '["lanterns by the harbour"]',
    reason: 'the provider sent JSON that is not an event',
  },
  {
    form: 'an error whose code is a sentence',
    text: JSON.stringify({ type: 'error', error: { code: 'lanterns by the harbour' } }),
    reason: 'the provider sent an error with no readable code',
  },
])('it keeps the words of the provider out of the reason for $form', async (row) => {
  const ctx = await setupTest();

  const reading = ctx.readEvents();

  await ctx.stream.write(row.text);

  const events = await reading;

  expect(events).toStrictEqual([{ kind: 'dropped', reason: row.reason }]);
});

test('it names the error code that the provider sent when that drops the call', async () => {
  const ctx = await setupTest();

  const reading = ctx.readEvents();

  await ctx.stream.write(JSON.stringify({ type: 'error', error: { code: 'rate_limit_exceeded' } }));

  const events = await reading;

  expect(events).toStrictEqual([
    { kind: 'dropped', reason: 'the provider sent the error rate_limit_exceeded' },
  ]);
});

test('it says that the provider closed the socket when that drops the call', async () => {
  const ctx = await setupTest();

  const reading = ctx.readEvents();

  await ctx.stream.close();

  const events = await reading;

  expect(events).toStrictEqual([{ kind: 'dropped', reason: 'the provider closed the socket' }]);
});
