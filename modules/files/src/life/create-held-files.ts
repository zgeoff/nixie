import type { ActionOrigin } from '@heynixie/kernel';

// A staged file's name and key, which live only in this process until the file is saved. A crash
// loses them, so the bytes it leaves open to nobody, and the clean-up removes them.
export interface HeldFile {
  readonly key: Uint8Array;

  // An upload's name comes with its bytes.
  readonly name: string;
  readonly mediaType: string;

  // The type a message counts the file under: for an upload, the type it said, which its rule
  // took, even once its bytes are stored as another.
  readonly ruleType: string;
  readonly bytes: number;
  readonly durationMs: number | null;
  readonly action: Pick<ActionOrigin, 'actor' | 'cause'> | null;

  // Uploaded by a client, which names it by its ID. Any other staged file is named by its holder.
  readonly isUpload: boolean;

  // false while an upload's bytes are still coming
  readonly isStored: boolean;
}

export type HeldFiles = Map<string, HeldFile>;

export function createHeldFiles(): HeldFiles {
  return new Map();
}
