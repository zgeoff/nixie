interface SentPart {
  readonly mimeType: string;
  readonly parts: readonly SentPart[];
}

// Whether a sent mail holds an HTML part anywhere in its tree, such as beside the text in a
// multipart/alternative, or inside a multipart/mixed that also carries a file.
export function hasSentHTML(part: SentPart): boolean {
  return part.mimeType === 'text/html' || part.parts.some((child) => hasSentHTML(child));
}
