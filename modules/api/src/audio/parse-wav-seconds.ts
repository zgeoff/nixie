// The length of a RIFF WAVE file: the size of its data chunk over the byte rate of its format
// chunk. A data chunk that claims more than the file holds, as a streamed file's does, counts as
// the rest of the file.
export function parseWAVSeconds(bytes: Uint8Array): number | null {
  if (bytes.length < 12 || toTag(bytes, 0) !== 'RIFF' || toTag(bytes, 8) !== 'WAVE') {
    return null;
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  let byteRate = 0;
  let offset = 12;

  while (offset + 8 <= bytes.length) {
    const tag = toTag(bytes, offset);
    const size = view.getUint32(offset + 4, true);
    const body = offset + 8;

    if (tag === 'fmt ' && body + 12 <= bytes.length) {
      byteRate = view.getUint32(body + 8, true);
    }

    if (tag === 'data') {
      const length = size === 0 ? bytes.length - body : Math.min(size, bytes.length - body);

      return byteRate === 0 ? null : length / byteRate;
    }

    // chunks sit on even offsets
    offset = body + size + (size % 2);
  }

  return null;
}

function toTag(bytes: Uint8Array, offset: number): string {
  return String.fromCodePoint(...bytes.subarray(offset, offset + 4));
}
