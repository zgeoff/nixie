import type { ActionOrigin } from '@heynixie/kernel';

// A staged file's name and key, which live only in this process until the file is kept. A crash
// loses them, so the bytes it leaves open to nobody, and the next start removes them.
export interface HeldFile {
  readonly key: Uint8Array;
  readonly name: string;
  readonly mediaType: string;
  readonly bytes: number;
  readonly durationMs: number | null;
  readonly action: ActionOrigin | null;

  // Uploaded by a client, which names it by its ID. Any other staged file is named by its holder.
  readonly isUpload: boolean;

  // false while an upload's bytes are still coming
  readonly isStored: boolean;
}

export type HeldFiles = Map<string, HeldFile>;

export function createHeldFiles(): HeldFiles {
  return new Map();
}
