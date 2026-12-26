const ENDING_TYPES: Readonly<Record<string, string>> = {
  csv: 'text/csv',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  html: 'text/html',
  json: 'application/json',
  md: 'text/markdown',
  parquet: 'application/vnd.apache.parquet',
  pdf: 'application/pdf',
  sqlite: 'application/vnd.sqlite3',
  svg: 'image/svg+xml',
  tsv: 'text/tab-separated-values',
  txt: 'text/plain',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  xml: 'application/xml',
  zip: 'application/zip',
};

// The media type of a file: from its bytes for PNG, JPEG, GIF and WebP, else from its name's ending,
// else plain bytes.
export function pickMediaType(name: string, bytes: Uint8Array): string {
  const picture = pickPictureType(bytes);

  if (picture !== null) {
    return picture;
  }

  const dot = name.lastIndexOf('.');
  const ending = dot < 1 ? '' : name.slice(dot + 1).toLowerCase();

  return Object.hasOwn(ENDING_TYPES, ending)
    ? (ENDING_TYPES[ending] ?? 'application/octet-stream')
    : 'application/octet-stream';
}

function pickPictureType(bytes: Uint8Array): string | null {
  if (hasBytes(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return 'image/png';
  }

  if (hasBytes(bytes, [0xff, 0xd8, 0xff])) {
    return 'image/jpeg';
  }

  if (hasBytes(bytes, [0x47, 0x49, 0x46, 0x38])) {
    return 'image/gif';
  }

  // RIFF, then the length, then WEBP
  const isWebP =
    hasBytes(bytes, [0x52, 0x49, 0x46, 0x46]) &&
    hasBytes(bytes.subarray(8), [0x57, 0x45, 0x42, 0x50]);

  return isWebP ? 'image/webp' : null;
}

function hasBytes(bytes: Uint8Array, start: readonly number[]): boolean {
  return start.every((byte, index) => bytes[index] === byte);
}
