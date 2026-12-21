import { parseAACSeconds } from './parse-aac-seconds.ts';
import { parseFLACSeconds } from './parse-flac-seconds.ts';
import { parseMP3Seconds } from './parse-mp3-seconds.ts';
import { parseMP4Seconds } from './parse-mp4-seconds.ts';
import { parseOggSeconds } from './parse-ogg-seconds.ts';
import { parseWAVSeconds } from './parse-wav-seconds.ts';
import { skipID3Tag } from './skip-id3-tag.ts';

type AudioMediaType =
  | 'audio/mpeg'
  | 'audio/wav'
  | 'audio/mp4'
  | 'audio/ogg'
  | 'audio/flac'
  | 'audio/aac';

export interface AudioInfo {
  readonly mediaType: AudioMediaType;
  readonly durationMs: number;

  // the length rounded up from the bytes' own, before any rounding to milliseconds, as a limit
  // on a recording's length counts it
  readonly roundedUpSeconds: number;
}

// The type and the length of an audio file, read from its bytes alone, or null for a file that
// none of the formats parses. The length is in whole milliseconds.
export function findAudioInfo(bytes: Uint8Array): AudioInfo | null {
  const found = findSeconds(bytes);

  if (found === null || !Number.isFinite(found.seconds) || found.seconds <= 0) {
    return null;
  }

  return {
    mediaType: found.mediaType,
    durationMs: Math.round(found.seconds * 1000),
    roundedUpSeconds: Math.ceil(found.seconds),
  };
}

interface Found {
  readonly mediaType: AudioMediaType;
  readonly seconds: number;
}

function findSeconds(bytes: Uint8Array): Found | null {
  const candidates: readonly (() => Found | null)[] = [
    () => toFound('audio/wav', parseWAVSeconds(bytes)),
    () => toFound('audio/flac', parseFLACSeconds(bytes)),
    () => toFound('audio/ogg', parseOggSeconds(bytes)),
    () => toFound('audio/mp4', parseMP4Seconds(bytes)),
    () => findFramedSeconds(bytes),
  ];

  for (const candidate of candidates) {
    const found = candidate();

    if (found !== null) {
      return found;
    }
  }

  return null;
}

function toFound(mediaType: AudioMediaType, seconds: number | null): Found | null {
  return seconds === null ? null : { mediaType, seconds };
}

// MP3 and AAC both start with frames after an optional ID3 tag, and the layer bits of the first
// header tell them apart.
function findFramedSeconds(bytes: Uint8Array): Found | null {
  const start = skipID3Tag(bytes);

  return (
    toFound('audio/mpeg', parseMP3Seconds(bytes, start)) ??
    toFound('audio/aac', parseAACSeconds(bytes, start))
  );
}
