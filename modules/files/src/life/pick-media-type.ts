const MEDIA_TYPE = /^[a-z0-9][\w.+-]{0,63}\/[a-z0-9][\w.+-]{0,127}$/u;

// The bare type, in lower case. Whoever sent the file wrote it, so anything else in it is dropped,
// and text that is no type reads as plain bytes.
export function pickMediaType(given: string): string {
  const bare = (given.split(';')[0] ?? '').trim().toLowerCase();

  return MEDIA_TYPE.test(bare) ? bare : 'application/octet-stream';
}
