// the most data one JPEG segment holds after its 2 length bytes
const SEGMENT_DATA_BYTES = 65_533;

// The JPEG with blank APP2 segments just after its start, as a phone adds its own data such as a
// depth map, until it holds at least the bytes asked. A test reaches a photo of many megabytes
// this way without the memory that encoding as many megabytes of pixels takes.
export function addCameraData(jpeg: Uint8Array, byteCount: number): Uint8Array {
  const segments = Math.max(Math.ceil((byteCount - jpeg.length) / (SEGMENT_DATA_BYTES + 4)), 0);

  const padded = new Uint8Array(jpeg.length + segments * (SEGMENT_DATA_BYTES + 4));

  padded.set(jpeg.subarray(0, 2));

  for (let segment = 0; segment < segments; segment += 1) {
    const length = SEGMENT_DATA_BYTES + 2;

    padded.set([0xff, 0xe2, length >> 8, length & 0xff], 2 + segment * (SEGMENT_DATA_BYTES + 4));
  }

  padded.set(jpeg.subarray(2), 2 + segments * (SEGMENT_DATA_BYTES + 4));

  return padded;
}
