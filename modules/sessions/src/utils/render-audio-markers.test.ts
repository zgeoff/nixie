import { expect, test } from 'bun:test';
import { buildMockLogRecord } from '@heynixie/log/test-utils';
import { renderAudioMarkers } from './render-audio-markers';

test('it renders a marker with the name and length of each audio file', () => {
  const record = buildMockLogRecord({
    kind: 'owner_message',
    payload: { audio: [{ mediaType: 'audio/mpeg', bytes: 3_400_000, durationSeconds: 214 }] },
    erasable: { status: 'readable', fields: { text: 'Hear this.', audioNames: ['song.mp3'] } },
  });

  expect(renderAudioMarkers(record, () => 'a1b2c3d4e5f6')).toStrictEqual([
    '<dropped-audio id="a1b2c3d4e5f6" n="1" name="song.mp3" duration="3:34"/>',
  ]);
});

test('it escapes a quote in the name of a file', () => {
  const record = buildMockLogRecord({
    kind: 'owner_message',
    payload: { audio: [{ mediaType: 'audio/mpeg', bytes: 3_400_000, durationSeconds: 214 }] },
    erasable: { status: 'readable', fields: { text: 'Hear this.', audioNames: ['a" b.mp3'] } },
  });

  expect(renderAudioMarkers(record, () => 'a1b2c3d4e5f6')).toStrictEqual([
    '<dropped-audio id="a1b2c3d4e5f6" n="1" name="a&quot; b.mp3" duration="3:34"/>',
  ]);
});

test('it renders no marker for a message that a forget made unreadable', () => {
  const record = buildMockLogRecord({
    kind: 'owner_message',
    payload: { audio: [{ mediaType: 'audio/mpeg', bytes: 3_400_000, durationSeconds: 214 }] },
    erasable: { status: 'shredded' },
  });

  expect(renderAudioMarkers(record)).toStrictEqual([]);
});

test('it renders no marker for a message with no audio', () => {
  const record = buildMockLogRecord({
    kind: 'owner_message',
    payload: {},
    erasable: { status: 'readable', fields: { text: 'Hello.' } },
  });

  expect(renderAudioMarkers(record)).toStrictEqual([]);
});
