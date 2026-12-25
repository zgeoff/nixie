import { expect, onTestFinished, test } from 'bun:test';
import { manualClock, waitForQuiet } from '@heynixie/kernel/test-utils';
import { openGrokSession } from './open-grok-session.ts';
import { createGrokStandIn } from './test-utils/create-grok-stand-in.ts';
import type { GrokEvent } from './types.ts';

async function setupTest() {
  const service = createGrokStandIn();
  const clock = manualClock(0);

  const socket = await service.connect('wss://api.grok.com/v1/realtime');

  const session = await openGrokSession({
    socket,
    clock,
    opening: {
      model: 'grok-voice-3.0',
      instructions: 'Speak briefly.',
      voice: 'eve',
      tools: [{ name: 'garden_dig', description: 'Dig a bed.', inputSchema: { type: 'object' } }],
      signal: new AbortController().signal,
    },
  });

  onTestFinished(() => session[Symbol.asyncDispose]());

  const events: GrokEvent[] = [];
  const ending: { reason: unknown } = { reason: null };

  const read = async (): Promise<void> => {
    try {
      for await (const event of session.events) {
        events.push(event);
      }
    } catch (error) {
      ending.reason = error;
    }
  };

  void read();

  // Sends events of the service, and waits until nixie has read them.
  const emit = async (...sent: object[]): Promise<void> => {
    for (const event of sent) {
      socket.emit(event);
    }

    await waitForQuiet();
  };

  // One reply with sound, sent in full. The browser hasn't played it yet.
  const reply = (id: string, transcript: string): Promise<void> =>
    emit(
      { type: 'response.created', response: { id } },
      {
        type: 'response.output_audio.delta',
        response_id: id,
        item_id: `${id}-item`,
        delta: 'AQI=',
      },
      { type: 'response.output_audio_transcript.done', response_id: id, transcript },
      { type: 'response.done', response: { id, status: 'completed' } },
    );

  const askForTool = (id: string, callID: string): Promise<void> =>
    emit(
      { type: 'response.created', response: { id } },
      {
        type: 'response.function_call_arguments.done',
        response_id: id,
        call_id: callID,
        name: 'garden_dig',
        arguments: '{"beds":2}',
      },
      { type: 'response.done', response: { id, status: 'completed' } },
    );

  const noteBrowser = async (signal: string): Promise<void> => {
    session.noteBrowser(signal);

    await waitForQuiet();
  };

  await waitForQuiet();

  events.length = 0;

  socket.sent.splice(0);

  return {
    socket,
    session,
    clock,
    events,
    emit,
    reply,
    askForTool,
    noteBrowser,
    readReason: () => (ending.reason instanceof Error ? ending.reason.message : ending.reason),
    listSent: () => socket.sent.map((event) => event.type),
  };
}

test('it plays the sound of a reply as it comes, and gives its words once the browser has played it', async () => {
  const ctx = await setupTest();

  await ctx.emit({
    type: 'conversation.item.input_audio_transcription.completed',
    item_id: 'u1',
    transcript: 'Which day follows Monday?',
  });

  await ctx.reply('r1', 'Tuesday.');

  const beforeItPlayed = [...ctx.events];

  await ctx.noteBrowser('drained:1');

  expect({ beforeItPlayed, after: ctx.events.slice(beforeItPlayed.length) }).toStrictEqual({
    beforeItPlayed: [
      { kind: 'heard', text: 'Which day follows Monday?' },
      { kind: 'signal', text: 'response:1' },
      { kind: 'sound', bytes: new Uint8Array([1, 2]) },
      { kind: 'signal', text: 'finished:1' },
    ],
    after: [{ kind: 'spoke', text: 'Tuesday.', isCutShort: false }, { kind: 'quiet' }],
  });
});

test('it passes the microphone on, and finds the speech itself while a reply plays', async () => {
  const ctx = await setupTest();

  ctx.session.hear(new Uint8Array([1, 2]));

  await ctx.reply('r1', 'Tuesday.');
  await ctx.noteBrowser('drained:1');

  expect(ctx.socket.sent).toStrictEqual([
    { type: 'input_audio_buffer.append', audio: 'AQI=' },
    { type: 'session.update', session: { turn_detection: null } },
    { type: 'session.update', session: { turn_detection: { type: 'server_vad' } } },
  ]);
});

test('it takes no word that an older reply has played', async () => {
  const ctx = await setupTest();

  await ctx.reply('r1', 'Tuesday.');
  await ctx.noteBrowser('drained:0');

  expect(ctx.events.filter((event) => event.kind === 'spoke')).toStrictEqual([]);
});

test('it cuts a reply short when the user speaks over it, and has the service answer them once', async () => {
  const ctx = await setupTest();

  await ctx.reply('r1', 'Tuesday comes after Monday.');

  ctx.events.length = 0;

  ctx.socket.sent.splice(0);

  await ctx.noteBrowser('overlap');
  await ctx.noteBrowser('quiet');
  await ctx.emit({ type: 'input_audio_buffer.committed', item_id: 'u2' });

  expect({ events: ctx.events, sent: ctx.listSent() }).toStrictEqual({
    events: [
      { kind: 'spoke', text: 'Tuesday comes after Monday.', isCutShort: true },
      { kind: 'signal', text: 'heard' },
      { kind: 'started' },
    ],
    sent: [
      'conversation.item.delete',
      'input_audio_buffer.commit',
      'session.update',
      'response.create',
    ],
  });
});

test('it cancels a reply that the service still sends when the user speaks over it', async () => {
  const ctx = await setupTest();

  await ctx.emit(
    { type: 'response.created', response: { id: 'r1' } },
    { type: 'response.output_audio.delta', response_id: 'r1', delta: 'AQI=' },
  );

  await ctx.noteBrowser('overlap');
  await ctx.noteBrowser('quiet');

  const before = ctx.listSent();

  await ctx.emit({ type: 'response.done', response: { id: 'r1', status: 'cancelled' } });

  expect([before, ctx.listSent().slice(before.length)]).toStrictEqual([
    ['session.update', 'response.cancel'],
    ['input_audio_buffer.commit'],
  ]);
});

test('it asks the user to repeat when the service does not settle an interruption in time', async () => {
  const ctx = await setupTest();

  await ctx.reply('r1', 'Tuesday.');
  await ctx.noteBrowser('overlap');
  await ctx.noteBrowser('quiet');

  ctx.events.length = 0;

  ctx.clock.advance(5000);

  await waitForQuiet();

  // Words of the turn that was given up, and then those of the next one.
  await ctx.emit(
    { type: 'input_audio_buffer.committed', item_id: 'old' },
    { type: 'input_audio_buffer.cleared' },
    { type: 'input_audio_buffer.speech_started', item_id: 'new' },
    {
      type: 'conversation.item.input_audio_transcription.completed',
      item_id: 'old',
      transcript: 'Half a word',
    },
    {
      type: 'conversation.item.input_audio_transcription.completed',
      item_id: 'new',
      transcript: 'And after that?',
    },
  );

  expect(ctx.events).toStrictEqual([
    { kind: 'signal', text: 'retry:commit' },
    { kind: 'signal', text: 'heard' },
    { kind: 'started' },
    { kind: 'heard', text: 'And after that?' },
  ]);
});

test('it drops the session when the service does not clear its sound in time', async () => {
  const ctx = await setupTest();

  await ctx.reply('r1', 'Tuesday.');
  await ctx.noteBrowser('overlap');
  await ctx.noteBrowser('quiet');

  ctx.clock.advance(5000);

  await waitForQuiet();

  ctx.clock.advance(5000);

  await waitForQuiet();

  expect(ctx.readReason()).toBe('the service did not clear its sound within 5 seconds');
});

test('it asks for the tools of a reply together, and for one more reply once every result was taken', async () => {
  const ctx = await setupTest();

  await ctx.askForTool('r1', 'c1');

  const events = [...ctx.events];

  await ctx.session.giveResults('r1', [{ id: 'c1', text: 'Two beds are dug.' }]);

  expect({ events, sent: ctx.socket.sent }).toStrictEqual({
    events: [
      { kind: 'signal', text: 'response:1' },
      { kind: 'asks', id: 'r1', requests: [{ id: 'c1', name: 'garden_dig', input: '{"beds":2}' }] },
    ],
    sent: [
      {
        type: 'conversation.item.create',
        item: { type: 'function_call_output', call_id: 'c1', output: 'Two beds are dug.' },
      },
      { type: 'response.create' },
    ],
  });
});

test('it asks for no second reply when the user spoke before the results came', async () => {
  const ctx = await setupTest();

  await ctx.askForTool('r1', 'c1');
  await ctx.emit({ type: 'input_audio_buffer.speech_started', item_id: 'u2' });
  await ctx.session.giveResults('r1', [{ id: 'c1', text: 'Two beds are dug.' }]);

  await ctx.emit(
    { type: 'response.created', response: { id: 'r2' } },
    { type: 'response.done', response: { id: 'r2', status: 'completed' } },
  );

  expect(ctx.listSent()).toStrictEqual(['conversation.item.create']);
});

test('it asks for a reply to results that came while the model answered something else', async () => {
  const ctx = await setupTest();

  await ctx.askForTool('r1', 'c1');

  await ctx.emit(
    { type: 'input_audio_buffer.speech_started', item_id: 'u2' },
    { type: 'response.created', response: { id: 'r2' } },
  );

  await ctx.session.giveResults('r1', [{ id: 'c1', text: 'Two beds are dug.' }]);

  const before = ctx.listSent();

  await ctx.emit({ type: 'response.done', response: { id: 'r2', status: 'completed' } });

  expect([before, ctx.listSent().slice(before.length)]).toStrictEqual([
    ['conversation.item.create'],
    ['response.create'],
  ]);
});

test('it passes a request on once when the service sends it twice', async () => {
  const ctx = await setupTest();

  await ctx.askForTool('r1', 'c1');
  await ctx.session.giveResults('r1', [{ id: 'c1', text: 'Two beds are dug.' }]);
  await ctx.askForTool('r2', 'c1');

  expect(ctx.events.filter((event) => event.kind === 'asks')).toHaveLength(1);
});

test('it says a line at once when nothing is said, and after the reply when one plays', async () => {
  const ctx = await setupTest();

  ctx.session.say('The frost comes tonight.', 'aloud');

  await ctx.reply('r1', 'The frost comes tonight.');

  ctx.session.say('Time is up.', 'aloud');

  const whileItPlays = ctx.socket.sent.filter((event) => event.type === 'response.create');

  await ctx.noteBrowser('drained:1');

  const quietBefore = ctx.events.some((event) => event.kind === 'quiet');

  await ctx.reply('r2', 'Time is up.');
  await ctx.noteBrowser('drained:2');

  expect({
    whileItPlays,
    all: ctx.socket.sent.filter((event) => event.type === 'response.create').length,
    quiet: [quietBefore, ctx.events.at(-1)],
  }).toStrictEqual({
    whileItPlays: [
      {
        type: 'response.create',
        response: {
          instructions: 'Say these exact words, and nothing else: "The frost comes tonight."',
        },
      },
    ],
    all: 2,
    quiet: [false, { kind: 'quiet' }],
  });
});

test('it gives background as words of the user side, and asks for no reply to it', async () => {
  const ctx = await setupTest();

  ctx.session.say('Background information only: "rain"', 'background');

  await waitForQuiet();

  expect(ctx.socket.sent).toStrictEqual([
    {
      type: 'conversation.item.create',
      item: {
        type: 'message',
        role: 'user',
        content: [{ type: 'input_text', text: 'Background information only: "rain"' }],
      },
    },
  ]);
});

test('it says that a reply failed, so the page can ask the user to repeat', async () => {
  const ctx = await setupTest();

  await ctx.emit(
    { type: 'response.created', response: { id: 'r1' } },
    { type: 'response.done', response: { id: 'r1', status: 'failed' } },
  );

  expect(ctx.events).toContainEqual({ kind: 'signal', text: 'retry' });
});

test.each([
  [
    'names a code',
    { code: 'rate_limit_exceeded' },
    'the service sent the error rate_limit_exceeded',
  ],
  [
    'holds words',
    { code: 'lanterns by the harbour' },
    'the service sent an error with no readable code',
  ],
])('it drops the session on an error that %s, and says why', async (_name, error, reason) => {
  const ctx = await setupTest();

  await ctx.emit({ type: 'error', error });

  expect([ctx.readReason(), ctx.socket.isClosed()]).toStrictEqual([reason, true]);
});

test('it gives what was said before the service closed the socket, and then why it ended', async () => {
  const ctx = await setupTest();

  await ctx.reply('r1', 'Tuesday.');

  ctx.socket.drop();

  await waitForQuiet();

  expect([ctx.events.at(-1), ctx.readReason()]).toStrictEqual([
    { kind: 'spoke', text: 'Tuesday.', isCutShort: true },
    'the service closed the socket',
  ]);
});

test('it ends without a reason when nixie closes it, and refuses the results that still wait', async () => {
  const ctx = await setupTest();

  await ctx.askForTool('r1', 'c1');
  await ctx.session[Symbol.asyncDispose]();

  const late = ctx.session.giveResults('r1', [{ id: 'c1', text: 'Two beds are dug.' }]);

  await expect(late).rejects.toThrow('the session ended');

  expect([ctx.readReason(), ctx.socket.sent.length]).toStrictEqual([null, 0]);
});
