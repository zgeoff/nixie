import { toASCIIBytes } from './to-ascii-bytes.ts';
import { toUint32Bytes } from './to-uint32-bytes.ts';

export interface MP4Options {
  readonly timescale: number;
  readonly duration: number;

  // the handler type of each track box after the movie header, such as 'soun' for sound and
  // 'vide' for video; one sound track when left out
  readonly tracks?: readonly string[];
}

// An M4A file that holds a file type box and a movie box with its movie header, which gives the
// length as a duration in units of the timescale, and a track box for each track, which holds
// only a media box with its handler.
export function buildMP4Bytes(options: MP4Options): Uint8Array<ArrayBuffer> {
  const header = [
    ...toUint32Bytes(108, false),
    ...toASCIIBytes('mvhd'),
    0,
    0,
    0,
    0,
    ...toUint32Bytes(0, false),
    ...toUint32Bytes(0, false),
    ...toUint32Bytes(options.timescale, false),
    ...toUint32Bytes(options.duration, false),
    ...Array.from({ length: 80 }, () => 0),
  ];

  const tracks = (options.tracks ?? ['soun']).flatMap((handlerType) => buildTrack(handlerType));

  return Uint8Array.from([
    ...toUint32Bytes(16, false),
    ...toASCIIBytes('ftyp'),
    ...toASCIIBytes('M4A '),
    ...toUint32Bytes(0, false),
    ...toUint32Bytes(8 + header.length + tracks.length, false),
    ...toASCIIBytes('moov'),
    ...header,
    ...tracks,
  ]);
}

// The handler box holds a version and flags, 4 bytes of nothing, the handler type, 12 reserved
// bytes and an empty name.
function buildTrack(handlerType: string): number[] {
  const handler = [
    ...toUint32Bytes(33, false),
    ...toASCIIBytes('hdlr'),
    ...toUint32Bytes(0, false),
    ...toUint32Bytes(0, false),
    ...toASCIIBytes(handlerType),
    ...Array.from({ length: 13 }, () => 0),
  ];

  return [
    ...toUint32Bytes(16 + handler.length, false),
    ...toASCIIBytes('trak'),
    ...toUint32Bytes(8 + handler.length, false),
    ...toASCIIBytes('mdia'),
    ...handler,
  ];
}
