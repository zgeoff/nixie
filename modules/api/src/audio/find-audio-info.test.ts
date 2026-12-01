import { expect, test } from 'bun:test';
import {
  buildADTSBytes,
  buildFLACBytes,
  buildMP3Bytes,
  buildMP4Bytes,
  buildOpusBytes,
  buildWAVBytes,
} from '@heynixie/testing';
import { findAudioInfo } from './find-audio-info';

test.each([
  ['a 214 second MP3', buildMP3Bytes(214), 'audio/mpeg', 214],
  ['a 12 second WAV', buildWAVBytes(12), 'audio/wav', 12],
  [
    'a FLAC of 90 seconds',
    buildFLACBytes({ sampleRate: 44_100, samples: 90 * 44_100 }),
    'audio/flac',
    90,
  ],
  [
    'an Opus file',
    buildOpusBytes({ preSkip: 312, lastGranule: 48_000 * 20 + 312 }),
    'audio/ogg',
    20,
  ],
  [
    'an M4A of 3 minutes and a half',
    buildMP4Bytes({ timescale: 1000, duration: 210_500 }),
    'audio/mp4',
    211,
  ],
  ['an ADTS AAC file', buildADTSBytes(430), 'audio/aac', 10],
] as const)(
  '#findAudioInfo reads the type and length of %s',
  (_name, bytes, mediaType, seconds) => {
    expect(findAudioInfo(bytes)).toStrictEqual({ mediaType, durationSeconds: seconds });
  },
);

test('#findAudioInfo reads an MP3 that follows an ID3 tag', () => {
  const tag = [0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 4, 9, 9, 9, 9];
  const bytes = Uint8Array.from([...tag, ...buildMP3Bytes(30)]);

  expect(findAudioInfo(bytes)).toStrictEqual({ mediaType: 'audio/mpeg', durationSeconds: 30 });
});

test.each([
  ['an empty file', new Uint8Array(0)],
  ['text', new TextEncoder().encode('just some words, not sound at all '.repeat(40))],
  ['a PNG image', Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7, 7, 7, 7])],
  ['an M4A with no track', buildMP4Bytes({ timescale: 1000, duration: 5000, tracks: 0 })],
  [
    'an M4A cut inside its movie header',
    buildMP4Bytes({ timescale: 1000, duration: 5000 }).subarray(0, 40),
  ],
  [
    // an ftyp box of 16 bytes, then a moov box of 24 bytes that holds an 8 byte trak and an 8 byte
    // mvhd
    'an M4A whose movie header box is empty',
    Uint8Array.from([
      0,
      0,
      0,
      16,
      ...new TextEncoder().encode('ftypM4A '),
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      24,
      ...new TextEncoder().encode('moov'),
      0,
      0,
      0,
      8,
      ...new TextEncoder().encode('trak'),
      0,
      0,
      0,
      8,
      ...new TextEncoder().encode('mvhd'),
    ]),
  ],
  [
    // a segment table of 40 bytes puts the packet at byte 67, and the packet stops 2 bytes after
    // the OpusHead tag
    'an Opus file cut inside its header',
    Uint8Array.from([
      ...new TextEncoder().encode('OggS'),
      0,
      0x02,
      ...Array.from({ length: 20 }, () => 0),
      40,
      ...Array.from({ length: 40 }, () => 0),
      ...new TextEncoder().encode('OpusHead'),
      1,
      2,
    ]),
  ],
  [
    'a chain of an Opus file of 20 minutes and 1 second and one of 1 second',
    Uint8Array.from([
      ...buildOpusBytes({ preSkip: 0, lastGranule: 48_000 * 1201 }),
      ...buildOpusBytes({ preSkip: 0, lastGranule: 48_000 }),
    ]),
  ],
  ['a FLAC that leaves its sample count at 0', buildFLACBytes({ sampleRate: 44_100, samples: 0 })],
])('#findAudioInfo returns null for %s', (_name, bytes) => {
  expect(findAudioInfo(bytes)).toBeNull();
});
