export interface TestEXIF {
  // 1 is upright; 6 asks a viewer to turn the picture a quarter turn clockwise
  readonly orientation: number;

  // text that stands for what a camera writes, such as where the photo was taken
  readonly note: string;
}

// The JPEG with an EXIF segment just after its start, which holds an orientation and the note.
export function addEXIFSegment(jpeg: Uint8Array, exif: TestEXIF): Uint8Array {
  // big-endian TIFF, then one directory of one entry: the orientation, a short
  const tiff = [
    0x4d,
    0x4d,
    0,
    0x2a,
    0,
    0,
    0,
    8,
    0,
    1,
    0x01,
    0x12,
    0,
    3,
    0,
    0,
    0,
    1,
    0,
    exif.orientation,
    0,
    0,
    0,
    0,
    0,
    0,
  ];

  const body = [
    ...new TextEncoder().encode('Exif\0\0'),
    ...tiff,
    ...new TextEncoder().encode(exif.note),
  ];

  const length = body.length + 2;
  const segment = [0xff, 0xe1, length >> 8, length & 0xff, ...body];

  // set in place, so a photo of many megabytes is never spread into an array
  const tagged = new Uint8Array(jpeg.length + segment.length);

  tagged.set(jpeg.subarray(0, 2));
  tagged.set(segment, 2);
  tagged.set(jpeg.subarray(2), 2 + segment.length);

  return tagged;
}
