interface SentPart {
  readonly mimeType: string;
  readonly filename: string;
  readonly parts: readonly SentPart[];
}

// Whether a sent mail holds an HTML body part anywhere in its tree, such as beside the text in a
// multipart/alternative, or inside a multipart/mixed that also carries a file. An HTML file that
// the mail attaches is no body.
export function hasSentHTML(part: SentPart): boolean {
  return (
    (part.mimeType === 'text/html' && part.filename === '') ||
    part.parts.some((child) => hasSentHTML(child))
  );
}
