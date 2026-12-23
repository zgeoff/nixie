import type { Guest } from '../types.ts';

export interface FolderEntry {
  readonly kind: 'file' | 'dir' | 'link';

  // the permission bits in octal, such as 644
  readonly mode: string;

  // the bytes of a file, and 0 for any other kind
  readonly bytes: number;

  // where a link points, and an empty string for any other kind
  readonly target: string;

  // the path and the target hold one byte in each character, so a name of any bytes stays itself
  readonly path: string;
}

export interface FolderEnds {
  readonly from: Pick<Guest, 'exec'>;

  // the folder's absolute path in the old sandbox
  readonly source: string;
  readonly to: Pick<Guest, 'exec'>;

  // the folder's absolute path in the new sandbox
  readonly target: string;

  // stops the copy between its steps, and ends the command that runs
  readonly signal?: AbortSignal | undefined;
}
