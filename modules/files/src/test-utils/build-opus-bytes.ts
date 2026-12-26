import { toASCIIBytes } from './to-ascii-bytes.ts';
import { toUint32Bytes } from './to-uint32-bytes.ts';

export interface OpusOptions {
  readonly preSkip: number;

  // the granule position of the last page, in samples at 48 kHz
  readonly lastGranule: number;
}

// An Ogg file of 2 pages: the Opus header page, which begins the stream, and a last page that names
// the length.
export function buildOpusBytes(options: OpusOptions): Uint8Array<ArrayBuffer> {
  const head = [
    ...toASCIIBytes('OpusHead'),
    1,
    2,
    options.preSkip & 0xff,
    options.preSkip >> 8,
    ...toUint32Bytes(48_000, true),
    0,
    0,
    0,
  ];

  return Uint8Array.from([
    ...buildPage(0x02, 0n, head),
    ...buildPage(0, BigInt(options.lastGranule), [1, 2, 3]),
  ]);
}

function buildPage(headerType: number, granule: bigint, packet: readonly number[]): number[] {
  const position = new Uint8Array(8);

  new DataView(position.buffer).setBigInt64(0, granule, true);

  return [
    ...toASCIIBytes('OggS'),
    0,
    headerType,
    ...position,
    ...toUint32Bytes(1, true),
    ...toUint32Bytes(0, true),
    ...toUint32Bytes(0, true),
    1,
    packet.length,
    ...packet,
  ];
}
