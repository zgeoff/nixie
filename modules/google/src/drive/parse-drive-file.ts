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
  parents: z.array(googleID).optional(),
  spaces: z.array(z.string()).optional(),
  driveId: z.string().optional(),
  ownedByMe: z.boolean().optional(),
  shared: z.boolean().optional(),
  trashed: z.boolean().optional(),
  webViewLink: z.string().optional(),
  appProperties: z.record(z.string(), z.string()).optional(),
  capabilities: z.object({ canTrash: z.boolean().optional() }).optional(),
});

// A file from an answer of Google's, or null when the answer holds none. Google leaves out some fields
// of a file in a shared drive, so a field that is missing never makes a file private, yours or fit for
// the trash.
export function parseDriveFile(body: unknown): DriveFile | null {
  const parsed = driveFile.safeParse(body);

  if (!parsed.success) {
    return null;
  }

  const file = parsed.data;
  const parents = file.parents ?? [];
  const spaces = file.spaces ?? [];

  return {
    googleID: file.id,
    version: file.version,
    facts: {
      name: file.name,
      mimeType: file.mimeType,
      folder: parents.length === 1 ? (parents[0] ?? null) : null,
      isShared: file.shared !== false || file.driveId !== undefined,
      isOwned: file.ownedByMe === true,
      isInMyDrive: file.driveId === undefined && spaces.length === 1 && spaces[0] === 'drive',
      isTrashed: file.trashed !== false,
      canTrash: file.capabilities?.canTrash === true,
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
