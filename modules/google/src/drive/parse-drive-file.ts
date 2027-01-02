import { z } from 'zod';
import { MARKS_KEY } from '../sends/constants.ts';
import type { DriveFile } from './types.ts';

// An ID goes into the path of an address, where one of only dots would name another place.
const googleID = z.string().regex(/[^.]/u);

const driveFile = z.object({
  id: googleID,
  name: z.string().min(1),
  mimeType: z.string().min(1),
  size: z.string().regex(/^\d+$/u).optional(),
  modifiedTime: z.string().optional(),
  version: z.string().regex(/^\d+$/u),
  driveId: z.string().optional(),
  shared: z.boolean().optional(),
  trashed: z.boolean().optional(),
  webViewLink: z.string().optional(),
  appProperties: z.record(z.string(), z.string()).optional(),
});

// A file from an answer of Google's, or null when the answer holds none. Google leaves out some fields
// of a file in a shared drive, so a field that is missing never makes a file private.
export function parseDriveFile(body: unknown): DriveFile | null {
  const parsed = driveFile.safeParse(body);

  if (!parsed.success) {
    return null;
  }

  const file = parsed.data;

  return {
    googleID: file.id,
    version: file.version,
    facts: {
      name: file.name,
      mimeType: file.mimeType,
      isShared: file.shared !== false || file.driveId !== undefined,
      isTrashed: file.trashed !== false,
    },
    bytes: file.size === undefined ? null : Number(file.size),
    modifiedAt: toISOTime(file.modifiedTime),
    link: file.webViewLink ?? null,
    marks: file.appProperties?.[MARKS_KEY] ?? '',
  };
}

function toISOTime(text: string | undefined): string | null {
  const atMs = Date.parse(text ?? '');

  return Number.isNaN(atMs) ? null : new Date(atMs).toISOString();
}
