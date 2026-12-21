import { expect, test } from 'bun:test';
import { buildADTSBytes } from '../test-utils/build-adts-bytes.ts';
import { buildFLACBytes } from '../test-utils/build-flac-bytes.ts';
import { buildMP3Bytes } from '../test-utils/build-mp3-bytes.ts';
import { buildMP4Bytes } from '../test-utils/build-mp4-bytes.ts';
import { buildOpusBytes } from '../test-utils/build-opus-bytes.ts';
import { buildWAVBytes } from '../test-utils/build-wav-bytes.ts';
import { findAudioInfo } from './find-audio-info.ts';

// 8192 frames of 417 bytes at 128 kbit/s last 213.504 seconds, and 430 AAC frames of 1024 samples
// at 44.1 kHz last 9.9846 seconds.
test.each([
  {
    name: 'a 214 second MP3',
    bytes: buildMP3Bytes(214),
    info: { mediaType: 'audio/mpeg', durationMs: 213_504, roundedUpSeconds: 214 },
  },
  {
    name: 'a 12 second WAV',
    bytes: buildWAVBytes(12),
    info: { mediaType: 'audio/wav', durationMs: 12_000, roundedUpSeconds: 12 },
  },
  {
    name: 'a FLAC of 90 seconds',
    bytes: buildFLACBytes({ sampleRate: 44_100, samples: 90 * 44_100 }),
    info: { mediaType: 'audio/flac', durationMs: 90_000, roundedUpSeconds: 90 },
  },
  {
    name: 'an Opus file',
    bytes: buildOpusBytes({ preSkip: 312, lastGranule: 48_000 * 20 + 312 }),
    info: { mediaType: 'audio/ogg', durationMs: 20_000, roundedUpSeconds: 20 },
  },
  {
    name: 'an Opus file a quarter of a millisecond past 20 minutes',
    bytes: buildOpusBytes({ preSkip: 0, lastGranule: 48_000 * 1200 + 12 }),
    info: { mediaType: 'audio/ogg', durationMs: 1_200_000, roundedUpSeconds: 1201 },
  },
  {
    name: 'an M4A of 3 minutes and a half',
    bytes: buildMP4Bytes({ timescale: 1000, duration: 210_500 }),
    info: { mediaType: 'audio/mp4', durationMs: 210_500, roundedUpSeconds: 211 },
  },
  {
    name: 'an MP4 whose sound track follows a video track',
    bytes: buildMP4Bytes({ timescale: 1000, duration: 4000, tracks: ['vide', 'soun'] }),
    info: { mediaType: 'audio/mp4', durationMs: 4000, roundedUpSeconds: 4 },
  },
  {
    name: 'an ADTS AAC file',
    bytes: buildADTSBytes(430),
    info: { mediaType: 'audio/aac', durationMs: 9985, roundedUpSeconds: 10 },
  },
])('#findAudioInfo reads the type and length of $name', (row) => {
  expect(findAudioInfo(row.bytes)).toStrictEqual(row.info);
});

// 1148 frames of 417 bytes after the tag of 14 bytes last 29.91975 seconds
test('#findAudioInfo reads an MP3 that follows an ID3 tag', () => {
  const tag = [0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 4, 9, 9, 9, 9];
  const bytes = Uint8Array.from([...tag, ...buildMP3Bytes(30)]);

  expect(findAudioInfo(bytes)).toStrictEqual({
    mediaType: 'audio/mpeg',
    durationMs: 29_920,
    roundedUpSeconds: 30,
  });
});

test.each([
  ['an empty file', new Uint8Array(0)],
  ['text', new TextEncoder().encode('just some words, not sound at all '.repeat(40))],
  ['a PNG image', Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7, 7, 7, 7])],
  ['an M4A with no track', buildMP4Bytes({ timescale: 1000, duration: 5000, tracks: [] })],
  [
    'an MP4 whose only track is a video',
    buildMP4Bytes({ timescale: 1000, duration: 480, tracks: ['vide'] }),
  ],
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
