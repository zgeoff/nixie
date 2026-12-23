import { PNG_SIGNATURE } from './constants.ts';
import type { PictureSize } from './pick-pixel-box.ts';

export interface ParsedPNG {
  readonly size: PictureSize;

  // the picture's compressed bytes, in the pieces the file holds them in
  readonly compressed: readonly Uint8Array[];
}

const CHUNK_FRAME_BYTES = 12;

// Finds the size and the compressed pixels of a PNG of 8-bit red, green, blue and alpha with no
// interlacing, which is what Bun encodes every PNG as. It throws for any other.
export function parsePNG(png: Uint8Array): ParsedPNG {
  const file = Buffer.from(png.buffer, png.byteOffset, png.byteLength);
  const compressed: Uint8Array[] = [];
  let size: PictureSize | null = null;
  let offset = PNG_SIGNATURE.length;

  if (!file.subarray(0, offset).equals(PNG_SIGNATURE)) {
    throw new Error('the picture is no PNG');
  }

  while (offset + CHUNK_FRAME_BYTES <= file.byteLength) {
    const length = file.readUInt32BE(offset);
    const type = file.toString('latin1', offset + 4, offset + 8);
    const chunk = file.subarray(offset + 8, offset + 8 + length);

    if (type === 'IHDR' && chunk[8] === 8 && chunk[9] === 6 && chunk[12] === 0) {
      size = { width: chunk.readUInt32BE(0), height: chunk.readUInt32BE(4) };
    }

    if (type === 'IDAT') {
      compressed.push(chunk);
    }

    offset += CHUNK_FRAME_BYTES + length;
  }

  if (size === null) {
    throw new Error('the PNG is not 8 bits a channel with alpha');
  }

  return { size, compressed };
}
