import type { GoogleRequest } from '../wire/call-google.ts';

interface UploadParts {
  readonly metadata: Readonly<Record<string, unknown>>;

  // The type of the text itself, which Google turns into a Doc when the file is one.
  readonly mimeType: string;
  readonly text: string;
}

// The body of an upload that carries a file's facts and its whole text. The boundary is made of the
// mark, which no text can know before the send.
export function buildUploadBody(
  parts: UploadParts,
  mark: string,
): NonNullable<GoogleRequest['body']> {
  const boundary = `nixie-${mark}`;

  return {
    type: `multipart/related; boundary=${boundary}`,
    text: [
      `--${boundary}`,
      'Content-Type: application/json; charset=UTF-8',
      '',
      JSON.stringify(parts.metadata),
      `--${boundary}`,
      `Content-Type: ${parts.mimeType}; charset=UTF-8`,
      '',
      parts.text,
      `--${boundary}--`,
      '',
    ].join('\r\n'),
  };
}
