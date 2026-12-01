import { z } from 'zod';

export const driveListSchema = z.object({
  files: z.array(z.unknown()).exactOptional(),
  nextPageToken: z.string().exactOptional(),
});

// the fields to ask Drive for, which every file read and list names
export const driveFileFields =
  'id,name,mimeType,size,modifiedTime,version,shared,driveId,trashed,webViewLink,appProperties';

export const googleDocType = 'application/vnd.google-apps.document';
export const googleSheetType = 'application/vnd.google-apps.spreadsheet';
export const googleSlidesType = 'application/vnd.google-apps.presentation';
