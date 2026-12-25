import { z } from 'zod';

const uploadMetadata = z.strictObject({
  name: z.string().optional(),
  mimeType: z.string().optional(),
  appProperties: z.record(z.string(), z.string()).optional(),
});

export interface Upload {
  readonly metadata: z.infer<typeof uploadMetadata>;
  readonly mimeType: string;
  readonly text: string;
}

// The two parts of a multipart/related upload: the metadata as JSON, then the content. null for a body
// that has any other form.
export function parseUpload(contentType: string, body: string): Upload | null {
  const boundary = /^multipart\/related; boundary=(?<name>\S+)$/u.exec(contentType)?.groups?.[
    'name'
  ];

  const [before, metadata, content, after] = body.split(`--${boundary ?? ''}`);

  if (before !== '' || metadata === undefined || content === undefined || after !== '--\r\n') {
    return null;
  }

  const media = parsePart(content);
  const parsed = uploadMetadata.safeParse(JSON.parse(parsePart(metadata).text));

  return parsed.success ? { metadata: parsed.data, ...media } : null;
}

function parsePart(part: string): Pick<Upload, 'mimeType' | 'text'> {
  const start = part.indexOf('\r\n\r\n');
  const type = /content-type: (?<type>[^;\r]+)/iu.exec(part.slice(0, start))?.groups?.['type'];

  return { mimeType: type ?? '', text: part.slice(start + 4, -2) };
}
