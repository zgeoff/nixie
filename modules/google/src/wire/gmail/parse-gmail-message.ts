import { isRecord } from '@zgeoff/std';
import { z } from 'zod';

// By their names in lower case.
export type MailHeaders = ReadonlyMap<string, readonly string[]>;

export interface GmailPart {
  readonly partID: string;
  readonly mimeType: string;
  readonly filename: string;
  readonly headers: MailHeaders;
  readonly size: number;

  // The bytes when Gmail gave them with the message, or else the ID to read them by, or neither.
  readonly data: Uint8Array | null;
  readonly attachmentID: string | null;
  readonly parts: readonly GmailPart[];
}

export interface GmailMessage {
  readonly id: string;
  readonly threadID: string;

  // Gmail's own IDs of them.
  readonly labels: readonly string[];
  readonly snippet: string;
  readonly atMs: number;

  // Without its parts and headers for a message read as raw.
  readonly payload: GmailPart | null;
  readonly raw: Uint8Array | null;
}

const messageSchema = z.object({
  id: z.string().min(1),
  threadId: z.string().min(1),
  labelIds: z.array(z.string()).optional(),
  snippet: z.string().optional(),
  internalDate: z
    .string()
    .regex(/^\d{1,15}$/u)
    .optional(),
  payload: z.unknown().optional(),
  raw: z.string().optional(),
});

// A message as Gmail answers with it. Throws for JSON that is none.
export function parseGmailMessage(value: unknown): GmailMessage {
  const read = messageSchema.parse(value);

  return {
    id: read.id,
    threadID: read.threadId,
    labels: read.labelIds ?? [],
    snippet: read.snippet ?? '',
    atMs: Number(read.internalDate ?? 0),
    payload: parsePart(read.payload, 0),
    raw: read.raw === undefined ? null : new Uint8Array(Buffer.from(read.raw, 'base64url')),
  };
}

const headerSchema = z.object({ name: z.string(), value: z.string() });

const partSchema = z.object({
  partId: z.string().optional(),
  mimeType: z.string().optional(),
  filename: z.string().optional(),
  headers: z.array(headerSchema).optional(),
  body: z
    .object({
      size: z.number().optional(),
      data: z.string().optional(),
      attachmentId: z.string().optional(),
    })
    .optional(),
  parts: z.array(z.unknown()).optional(),
});

// Parts nest at most this deep. A part inside the deepest one is left out.
const MOST_DEPTH = 20;

function parsePart(value: unknown, depth: number): GmailPart | null {
  if (!isRecord(value) || depth > MOST_DEPTH) {
    return null;
  }

  const part = partSchema.parse(value);

  const headers = new Map<string, string[]>();

  for (const header of part.headers ?? []) {
    const name = header.name.toLowerCase();
    const values = headers.get(name) ?? [];

    values.push(header.value);
    headers.set(name, values);
  }

  return {
    partID: part.partId ?? '',
    mimeType: (part.mimeType ?? 'text/plain').toLowerCase(),
    filename: part.filename ?? '',
    headers,
    size: part.body?.size ?? 0,
    data:
      part.body?.data === undefined
        ? null
        : new Uint8Array(Buffer.from(part.body.data, 'base64url')),
    attachmentID: part.body?.attachmentId ?? null,
    parts: (part.parts ?? []).flatMap((child) => parsePart(child, depth + 1) ?? []),
  };
}
