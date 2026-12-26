export interface StoredPart {
  readonly partID: string;
  readonly mimeType: string;
  readonly filename: string;
  readonly headers: readonly (readonly [string, string])[];

  // the part's bytes, which a read answers inline or by attachment ID
  readonly bytes: Uint8Array;
  readonly parts: readonly StoredPart[];
}

export interface StoredWords {
  readonly headers: readonly (readonly [string, string])[];
  readonly root: StoredPart;
}

// Reads a raw message as Gmail answers with it: its headers, and a tree of parts with their bytes.
export function parseStoredMail(raw: Uint8Array): StoredWords {
  const text = Buffer.from(raw).toString('utf8');

  // Gmail leaves the ID of the root part empty.
  const entity = parseEntity(text, '');

  return { headers: entity.headers, root: entity.part };
}

interface Entity {
  readonly headers: readonly (readonly [string, string])[];
  readonly part: StoredPart;
}

function parseEntity(text: string, partID: string): Entity {
  const split = text.indexOf('\r\n\r\n');
  const head = split === -1 ? text : text.slice(0, split);
  const body = split === -1 ? '' : text.slice(split + 4);

  const headers = unfold(head).map((line): readonly [string, string] => {
    const colon = line.indexOf(':');

    return [line.slice(0, colon), line.slice(colon + 1).trim()];
  });

  const contentType = findHeader(headers, 'content-type') ?? 'text/plain';
  const mimeType = contentType.split(';')[0]?.trim().toLowerCase() ?? 'text/plain';
  const boundary = /boundary="?(?<boundary>[^";]+)"?/iu.exec(contentType)?.groups?.['boundary'];

  if (mimeType.startsWith('multipart/') && boundary !== undefined) {
    const parts = splitParts(body, boundary).map(
      (part, index) => parseEntity(part, buildChildID(partID, index)).part,
    );

    return {
      headers,
      part: { partID, mimeType, filename: '', headers, bytes: new Uint8Array(0), parts },
    };
  }

  const disposition = findHeader(headers, 'content-disposition') ?? '';
  const filename = /filename="(?<name>[^"]*)"/iu.exec(disposition)?.groups?.['name'] ?? '';
  const isBase64 = findHeader(headers, 'content-transfer-encoding')?.toLowerCase() === 'base64';

  return {
    headers,
    part: {
      partID,
      mimeType,
      filename,
      headers,
      bytes: new Uint8Array(toBytes(body, isBase64)),
      parts: [],
    },
  };
}

function unfold(head: string): string[] {
  return head.split('\r\n').reduce<string[]>((lines, line) => {
    if (/^[ \t]/u.test(line) && lines.length > 0) {
      lines[lines.length - 1] += ` ${line.trim()}`;
    } else if (line !== '') {
      lines.push(line);
    }

    return lines;
  }, []);
}

function findHeader(
  headers: readonly (readonly [string, string])[],
  name: string,
): string | undefined {
  return headers.find(([key]) => key.toLowerCase() === name)?.[1];
}

function splitParts(body: string, boundary: string): string[] {
  return body
    .split(`--${boundary}`)
    .slice(1)
    .filter((piece) => !piece.startsWith('--'))
    .map((piece) => piece.replace(/^\r\n/u, '').replace(/\r\n$/u, ''));
}

function buildChildID(parentID: string, index: number): string {
  return parentID === '' ? String(index) : `${parentID}.${String(index)}`;
}

function toBytes(body: string, isBase64: boolean): Buffer {
  return isBase64 ? Buffer.from(body.replaceAll(/\s+/gu, ''), 'base64') : Buffer.from(body);
}
