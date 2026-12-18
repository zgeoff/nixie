import type { InstalledUse, WiredTx } from '@heynixie/kernel';
import type { FileAsker, FileInfo, Files, KeepOptions, NewFile, StagedFile } from './types.ts';

// Joins a use to the running service. Only this package holds the symbol.
export const attachKey: unique symbol = Symbol('nixie.files.attach');

export type FilesPorts = Pick<Files, 'readInfo' | 'readBytes' | 'readIssues'> & {
  readonly stage: (file: NewFile, asker: FileAsker | undefined) => Promise<StagedFile>;
  readonly keep: (
    wired: WiredTx,
    feature: string,
    staged: StagedFile,
    options: KeepOptions,
  ) => Promise<FileInfo>;
  readonly keepUpload: (
    tx: FileAsker & { readonly wired: WiredTx },
    feature: string,
    fileID: string,
    options: KeepOptions,
  ) => Promise<FileInfo | null>;
};

export interface Attachable {
  readonly [attachKey]: (ports: FilesPorts) => () => void;
}

export function readAttachable(installed: InstalledUse): Attachable {
  const use: object = installed.use;

  if (!isAttachable(use)) {
    throw new TypeError(`${installed.feature} lists a files use that fileStore() did not build`);
  }

  return use;
}

function isAttachable(use: object): use is Attachable {
  return attachKey in use;
}
