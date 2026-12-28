import type { InstalledUse, Scope, SubjectRef, WiredReadPort, WiredTx } from '@heynixie/kernel';
import type {
  FileAsker,
  FileInfo,
  FileRead,
  FileReader,
  Files,
  NewFile,
  SaveOptions,
  StagedFile,
} from './types.ts';

// Joins a use to the running service. Only this package holds the symbol.
export const attachKey: unique symbol = Symbol('nixie.files.attach');

export type FilesPorts = Pick<Files, 'readInfo' | 'readBytes'> & {
  readonly stage: (file: NewFile, asker: FileAsker | undefined) => Promise<StagedFile>;
  readonly save: (
    wired: WiredTx,
    feature: string,
    staged: StagedFile,
    options: SaveOptions,
  ) => Promise<FileInfo>;
  readonly readOwn: <S extends Scope>(
    context: Pick<FileReader<S>, 'read'>,
    feature: string,
    fileID: string,
  ) => Promise<FileRead>;
};

export type ReadLegacyOwner = WiredReadPort<[item: SubjectRef, fileID: string], boolean>;

export interface Attachable {
  readonly readLegacyOwner?: ReadLegacyOwner | undefined;
  readonly [attachKey]: (ports: FilesPorts) => () => void;
}

export function readAttachable(installed: Pick<InstalledUse, 'use' | 'feature'>): Attachable {
  const use: object = installed.use;

  if (!isAttachable(use)) {
    throw new TypeError(`${installed.feature} lists a files use that files.use() did not build`);
  }

  return use;
}

function isAttachable(use: object): use is Attachable {
  return attachKey in use;
}
