import { expect, test } from 'bun:test';
import { createTurns } from './turns';

function setup() {
  const sent: string[] = [];
  const turns = createTurns(
    (message) => sent.push(message.type),
    () => sent.push('heard'),
  );
  return { sent, turns };
}
test('a silent gap before the next tool reply returns control to automatic detection', () => {
  const { turns } = setup();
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
test('a short interruption claims a turn and requests one reply after confirmation', () => {
  const { sent, turns } = setup();
  turns.startReply();
  turns.playAudio();
  turns.playAudio();
  turns.finishReply();
  turns.signal('overlap');
  turns.signal('overlap');
  turns.signal('drained');
  turns.signal('quiet');
  turns.signal('quiet');
  expect(sent).toEqual(['session.update', 'heard', 'input_audio_buffer.commit']);
  turns.committed();
  turns.committed();
  expect(sent.slice(3)).toEqual(['session.update', 'response.create']);
});
test('ordinary playback returns to automatic detection without creating a user request', () => {
  const { sent, turns } = setup();
  turns.startReply();
  turns.playAudio();
  turns.finishReply();
  turns.signal('drained');
  turns.signal('quiet');
  expect(sent).toEqual(['session.update', 'session.update']);
});
test('a cut during generation cancels once and suppresses the unfinished tool round', () => {
  const { sent, turns } = setup();
  turns.startReply();
  turns.playAudio();
  turns.signal('overlap');
  turns.signal('quiet');
  expect(turns.playAudio()).toBeFalse();
  expect(turns.finishReply()).toBeFalse();
  expect(sent.filter((x) => x === 'response.cancel')).toHaveLength(1);
  expect(sent.filter((x) => x === 'input_audio_buffer.commit')).toHaveLength(1);
});
test('tool-only responses and out-of-order hints cannot start manual turns', () => {
  const { sent, turns } = setup();
  turns.startReply();
  turns.signal('overlap');
  turns.signal('quiet');
  expect(turns.finishReply()).toBeTrue();
  turns.committed();
  expect(sent).toEqual([]);
});

test('an interruption waits for a requested tool follow-up to cancel before committing', () => {
  const { sent, turns } = setup();
  turns.startReply();
  turns.playAudio();
  turns.finishReply();
  turns.requestFollowup();
  turns.signal('overlap');
  turns.signal('quiet');
  expect(turns.startReply()).toBeFalse();
  expect(turns.committed()).toBeFalse();
  expect(sent).toEqual(['session.update', 'response.create', 'heard', 'response.cancel']);
  expect(turns.finishReply()).toBeFalse();
  turns.committed();
  expect(sent.slice(4)).toEqual(['input_audio_buffer.commit', 'session.update', 'response.create']);
});

test.each(['cancel', 'commit'])(
  'a missing %s confirmation drops the cut and keeps the next turn usable',
  (stage) => {
    const { sent, turns } = setup();
    turns.startReply();
    turns.playAudio();
    if (stage === 'commit') turns.finishReply();
    turns.signal('overlap');
    turns.signal('quiet');
    const before = sent.length;
    expect(turns.recover()).toBe(stage);
    expect(turns.isAutomatic()).toBeTrue();
    expect(turns.recover()).toBeUndefined();
    expect(turns.committed()).toBeFalse();
    expect(turns.startReply()).toBeFalse();
    expect(turns.playAudio()).toBeFalse();
    expect(turns.acceptsTools()).toBeFalse();
    expect(turns.finishReply()).toBeFalse();
    expect(sent.slice(before)).toEqual(['input_audio_buffer.clear', 'session.update']);
    turns.speechStarted();
    expect(turns.startReply()).toBeTrue();
    expect(turns.playAudio()).toBeTrue();
    expect(turns.finishReply()).toBeTrue();
  },
);

test.each([true, false])(
  'an already finished reply releases one commit when quiet comes first = %s',
  (quietFirst) => {
    const { sent, turns } = setup();
    turns.startReply();
    turns.playAudio();
    turns.signal('overlap');
    if (quietFirst) turns.signal('quiet');
    turns.cancelInactive();
    if (!quietFirst) turns.signal('quiet');
    turns.finishReply();
    expect(turns.committed()).toBeTrue();
    expect(turns.recover()).toBeUndefined();
    expect(sent.slice(2)).toEqual([
      'response.cancel',
      'input_audio_buffer.commit',
      'session.update',
      'response.create',
    ]);
  },
);
