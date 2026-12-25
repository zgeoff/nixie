// The short label of a media type, which is the part after the slash, such as csv for text/csv and svg
// for image/svg+xml.
export function describeMediaType(mediaType: string): string {
  const subtype = mediaType.split('/').at(1) ?? mediaType;

  return subtype.split('+').at(0) ?? subtype;
}
