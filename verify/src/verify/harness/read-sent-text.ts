interface SentPart {
  readonly mimeType: string;
  readonly filename: string;
  readonly bytes: Uint8Array;
  readonly parts: readonly SentPart[];
}

// The plain text of a sent mail: its first text/plain body part, found through any multipart
// wrapper. A text file that the mail attaches is no body.
export function readSentText(part: SentPart): string {
  if (part.mimeType === 'text/plain' && part.filename === '') {
    return new TextDecoder().decode(part.bytes);
  }

  for (const child of part.parts) {
    const text = readSentText(child);

    if (text !== '') {
      return text;
    }
  }

  return '';
}
