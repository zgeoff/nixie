import type { FileFacts } from './file-facts.ts';

// A file as Google holds it now.
export interface DriveFile {
  readonly googleID: string;

  // Moves on with every change of the file, also one that leaves its time of change alone.
  readonly version: string;
  readonly facts: FileFacts;

  // null for a Doc, a Sheet and other types of Google's own, which have no size.
  readonly bytes: number | null;

  // In ISO 8601, or null when Google gives none that can be read.
  readonly modifiedAt: string | null;
  readonly link: string | null;

  // The marks of nixie's latest changes, or an empty text for none.
  readonly marks: string;
}
