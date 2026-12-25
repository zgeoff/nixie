export interface TrashFile {
  readonly googleID: string;
  readonly version: string;
  readonly name: string;
  readonly mimeType: string;
  readonly folder: string;
}

// Whether the file is still the one that the card showed.
export function isSameTrashFile(shown: TrashFile, current: TrashFile): boolean {
  return (
    shown.googleID === current.googleID &&
    shown.version === current.version &&
    shown.name === current.name &&
    shown.mimeType === current.mimeType &&
    shown.folder === current.folder
  );
}
