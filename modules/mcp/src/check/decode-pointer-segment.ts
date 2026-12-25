// Reads a segment of a location, which cfworker percent-encodes in some places and not in others.
export function decodePointerSegment(segment: string): string {
  try {
    return unescapePointer(decodeURIComponent(segment));
  } catch {
    return unescapePointer(segment);
  }
}

function unescapePointer(segment: string): string {
  return segment.replaceAll('~1', '/').replaceAll('~0', '~');
}
