import { expect, test } from 'bun:test';
import { createTurns } from './create-turns';

function setupTest() {
  const sent: string[] = [];

  const turns = createTurns(
    (message) => {
      sent.push(message.type);
    },
    () => {
      sent.push('heard');
    },
  );

  return { sent, turns };
}

test('#createTurns a silent gap before the next tool reply returns control to automatic detection', () => {
  const turns = setupTest().turns;

  turns.startReply();
  turns.playAudio();
  turns.finishReply();
  turns.requestFollowup();
  turns.startReply();
  turns.signal('drained');

  expect(turns.isAutomatic()).toBeTrue();

  turns.playAudio();
  turns.signal('drained');

  expect(turns.isAutomatic()).toBeFalse();
});

test('#createTurns a short interruption claims a turn and requests one reply after confirmation', () => {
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

test('#createTurns ordinary playback returns to automatic detection without creating a user request', () => {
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

test('#createTurns a cut during generation cancels once and suppresses the unfinished tool round', () => {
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

test('#createTurns tool-only responses and out-of-order hints cannot start manual turns', () => {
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

test('#createTurns an interruption waits for a requested tool follow-up to cancel before committing', () => {
  const ctx = setupTest();
  const turns = ctx.turns;
  const sent = ctx.sent;

  turns.startReply();
  turns.playAudio();
  turns.finishReply();
  turns.requestFollowup();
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
  '#createTurns a missing %s confirmation drops the cut and keeps the next turn usable',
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
    expect(turns.isAutomatic()).toBeTrue();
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
  '#createTurns an already finished reply releases one commit when quiet comes first = %s',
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

test('it abandons speech rejected before quiet without accepting a late transcript', () => {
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
