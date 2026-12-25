export type BodyKind = 'html' | 'text' | 'picture' | 'binary';

const HTML_TYPE = /^(?:text\/html|application\/xhtml\+xml)$/u;

const TEXT_TYPE =
  /^(?:text\/.*|application\/(?:json|xml|javascript|ecmascript)|.*\+(?:json|xml))$/u;

// What a body of this content type is read as. One with no type is binary.
export function pickBodyKind(contentType: string | null): BodyKind {
  const mediaType = (contentType ?? '').split(';')[0]?.trim().toLowerCase() ?? '';

  if (HTML_TYPE.test(mediaType)) {
    return 'html';
  }

  if (TEXT_TYPE.test(mediaType)) {
    return 'text';
  }

  return mediaType.startsWith('image/') ? 'picture' : 'binary';
}
