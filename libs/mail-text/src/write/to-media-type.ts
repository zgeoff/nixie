const MEDIA_TYPE = /^[a-z0-9][a-z0-9!#$&^_.+-]{0,63}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,63}$/u;

// A media type that is safe in a header, or the one for plain bytes in place of any other text.
export function toMediaType(claimed: string): string {
  const type = claimed.toLowerCase();

  return MEDIA_TYPE.test(type) ? type : 'application/octet-stream';
}
