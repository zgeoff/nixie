// red, blue, green and white
const PALETTE = [255, 0, 0, 0, 0, 255, 0, 255, 0, 255, 255, 255];

// A GIF of 2 by 1 pixels with one frame for each pair of palette indices given: 0 for red, 1 for
// blue, 2 for green and 3 for white.
export function buildTestGIF(frames: readonly (readonly [number, number])[]): Uint8Array {
  return Uint8Array.from([
    ...new TextEncoder().encode('GIF89a'),
    2,
    0,
    1,
    0,

    // a global palette of 4 colours
    0x81,
    0,
    0,
    ...PALETTE,
    ...frames.flatMap((pixels) => buildFrame(pixels)),
    0x3b,
  ]);
}

// the codes of a 2 bit palette: clear is 4 and the end is 5
const CLEAR_CODE = 4;
const END_CODE = 5;

function buildFrame(pixels: readonly [number, number]): number[] {
  const data = packCodes([CLEAR_CODE, ...pixels, END_CODE]);

  return [
    // a delay of 10 hundredths of a second before the next frame
    0x21,
    0xf9,
    4,
    0,
    10,
    0,
    0,
    0,
    0x2c,
    0,
    0,
    0,
    0,
    2,
    0,
    1,
    0,
    0,
    2,
    data.length,
    ...data,
    0,
  ];
}

const CODE_BITS = 3;

// Packs each code into the next bits, lowest bit first, as LZW data in a GIF is laid out.
function packCodes(codes: readonly number[]): number[] {
  const bits = codes.flatMap((code) =>
    Array.from({ length: CODE_BITS }, (_, index) => (code >> index) & 1),
  );

  return Array.from({ length: Math.ceil(bits.length / 8) }, (_, byte) =>
    bits.slice(byte * 8, byte * 8 + 8).reduce((packed, bit, index) => packed | (bit << index), 0),
  );
}
