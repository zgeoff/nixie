interface SentPart {
  readonly mimeType: string;
  readonly bytes: Uint8Array;
  readonly parts: readonly SentPart[];
}

// The plain text of a sent mail: its first text/plain part, found through any multipart wrapper.
export function readSentText(part: SentPart): string {
  if (part.mimeType === 'text/plain') {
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
