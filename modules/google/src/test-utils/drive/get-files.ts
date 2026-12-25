import type { DriveState, StoredFile } from './types.ts';

// The files of an account, which has none at the start.
export function getFiles(
  state: Pick<DriveState, 'files'>,
  account: string,
): Map<string, StoredFile> {
  const known = state.files.get(account);

  if (known !== undefined) {
    return known;
  }

  const files = new Map<string, StoredFile>();

  state.files.set(account, files);

  return files;
}
