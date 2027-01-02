// The short label of a media type, which is the part after the slash, such as csv for text/csv and svg
// for image/svg+xml.
export function describeMediaType(mediaType: string): string {
  if (mediaType === 'application/octet-stream') {
    return 'Binary file';
  }

  const subtype = mediaType.split('/').at(1) ?? mediaType;
  const short = subtype.split('+').at(0) ?? '';

  return short === '' ? 'Unknown type' : short;
}
