import { expect, test } from 'bun:test';
import { createTurns } from './create-turns.ts';

function setupTest() {
  const sent: string[] = [];

  // Each message to the service, whole.
  const messages: unknown[] = [];

  const turns = createTurns(
    (message) => {
      sent.push(message.type);
      messages.push(message);
    },
    () => {
      sent.push('heard');
    },
  );

  return { sent, messages, turns };
}

test('it lets the service find the speech again in a silent gap before the next reply', () => {
  const ctx = setupTest();
  const turns = ctx.turns;

  turns.startReply();
  turns.playAudio();
  turns.finishReply();
  turns.requestReply(null);
  turns.startReply();
  turns.signal('drained');
  turns.playAudio();
  turns.signal('drained');

  expect(ctx.messages).toStrictEqual([
    { type: 'session.update', session: { turn_detection: null } },
    { type: 'response.create' },
    { type: 'session.update', session: { turn_detection: { type: 'server_vad' } } },
    { type: 'session.update', session: { turn_detection: null } },
  ]);
});

test('it commits a short interruption once, and asks for one reply to it', () => {
  const ctx = setupTest();
  const turns = ctx.turns;
  const sent = ctx.sent;

  turns.startReply();
  turns.playAudio();
  turns.playAudio();
  turns.finishReply();
  turns.signal('overlap');
  turns.signal('overlap');
  turns.signal('drained');
  turns.signal('quiet');
  turns.signal('quiet');

  expect(sent).toStrictEqual(['session.update', 'heard', 'input_audio_buffer.commit']);

  turns.committed();
  turns.committed();

  expect(sent.slice(3)).toStrictEqual(['session.update', 'response.create']);
});

test('it asks for no reply when one has played to its end', () => {
  const ctx = setupTest();
  const turns = ctx.turns;
  const sent = ctx.sent;

  turns.startReply();
  turns.playAudio();
  turns.finishReply();
  turns.signal('drained');
  turns.signal('quiet');

  expect(sent).toStrictEqual(['session.update', 'session.update']);
});

test('it cancels a reply once when it is cut short, and takes no more of it', () => {
  const ctx = setupTest();
  const turns = ctx.turns;
  const sent = ctx.sent;

  turns.startReply();
  turns.playAudio();
  turns.signal('overlap');
  turns.signal('quiet');

  expect(turns.playAudio()).toBeFalse();
  expect(turns.finishReply()).toBeFalse();
  expect(sent.filter((x) => x === 'response.cancel')).toHaveLength(1);
  expect(sent.filter((x) => x === 'input_audio_buffer.commit')).toHaveLength(1);
});

test('it takes no interruption of a reply without sound', () => {
  const ctx = setupTest();
  const turns = ctx.turns;
  const sent = ctx.sent;

  turns.startReply();
  turns.signal('overlap');
  turns.signal('quiet');

  expect(turns.finishReply()).toBeTrue();

  turns.committed();

  expect(sent).toStrictEqual([]);
});

test('it commits an interruption only once the reply it asked for is cancelled', () => {
  const ctx = setupTest();
  const turns = ctx.turns;
  const sent = ctx.sent;

  turns.startReply();
  turns.playAudio();
  turns.finishReply();
  turns.requestReply(null);
  turns.signal('overlap');
  turns.signal('quiet');

  expect(turns.startReply()).toBeFalse();
  expect(turns.committed()).toBeFalse();
  expect(sent).toStrictEqual(['session.update', 'response.create', 'heard', 'response.cancel']);
  expect(turns.finishReply()).toBeFalse();

  turns.committed();

  expect(sent.slice(4)).toStrictEqual([
    'input_audio_buffer.commit',
    'session.update',
    'response.create',
  ]);
});

test.each(['cancel', 'commit'])(
  'it drops an interruption when no answer to the %s comes, and takes the next turn',
  (stage) => {
    const ctx = setupTest();
    const turns = ctx.turns;
    const sent = ctx.sent;

    turns.startReply();
    turns.playAudio();

    if (stage === 'commit') {
      turns.finishReply();
    }

    turns.signal('overlap');
    turns.signal('quiet');

    const before = sent.length;

    expect(turns.recover()).toBe(stage);

    expect(ctx.messages.at(-1)).toStrictEqual({
      type: 'session.update',
      session: { turn_detection: { type: 'server_vad' } },
    });

    expect(turns.recover()).toBeNull();
    expect(turns.committed()).toBeFalse();
    expect(turns.startReply()).toBeFalse();
    expect(turns.playAudio()).toBeFalse();
    expect(turns.acceptsTools()).toBeFalse();
    expect(turns.finishReply()).toBeFalse();
    expect(sent.slice(before)).toStrictEqual(['input_audio_buffer.clear', 'session.update']);

    turns.speechStarted();

    expect(turns.startReply()).toBeTrue();
    expect(turns.playAudio()).toBeTrue();
    expect(turns.finishReply()).toBeTrue();
  },
);

test.each([true, false])(
  'it commits once when the reply had ended already, with the quiet first = %s',
  (quietFirst) => {
    const ctx = setupTest();
    const turns = ctx.turns;
    const sent = ctx.sent;

    turns.startReply();
    turns.playAudio();
    turns.signal('overlap');

    if (quietFirst) {
      turns.signal('quiet');
    }

    turns.cancelInactive();

    if (!quietFirst) {
      turns.signal('quiet');
    }

    turns.finishReply();

    expect(turns.committed()).toBeTrue();
    expect(turns.recover()).toBeNull();

    expect(sent.slice(2)).toStrictEqual([
      'response.cancel',
      'input_audio_buffer.commit',
      'session.update',
      'response.create',
    ]);
  },
);

test('it takes no late words of an interruption that it dropped', () => {
  const ctx = setupTest();

  ctx.turns.startReply();
  ctx.turns.playAudio();
  ctx.turns.signal('overlap');

  expect(ctx.turns.recover()).toBe('commit');
  expect(ctx.turns.acceptsTranscript()).toBeFalse();
  expect(ctx.turns.signal('quiet')).toBeFalse();
  expect(ctx.turns.committed()).toBeFalse();

  ctx.turns.speechStarted();

  expect(ctx.turns.acceptsTranscript()).toBeTrue();
});
