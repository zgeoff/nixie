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
