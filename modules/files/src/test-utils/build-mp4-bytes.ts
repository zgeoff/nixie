import { toASCIIBytes } from './to-ascii-bytes.ts';
import { toUint32Bytes } from './to-uint32-bytes.ts';

export interface MP4Options {
  readonly timescale: number;
  readonly duration: number;

  // how many track boxes follow the movie header; 1 when left out
  readonly tracks?: number;
}

// An M4A file that holds a file type box and a movie box with its movie header, which gives the
// length as a duration in units of the timescale, and empty track boxes.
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

  const tracks = Array.from({ length: options.tracks ?? 1 }, () => [
    ...toUint32Bytes(8, false),
    ...toASCIIBytes('trak'),
  ]).flat();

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
