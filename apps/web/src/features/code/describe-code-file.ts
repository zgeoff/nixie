import type { FileOrigin, ListedFile } from '../../system/modules/types.ts';

export function describeCodeFile(file: ListedFile): Promise<FileOrigin | null> {
  const origin = file.madeWith?.type === 'code.run' ? { label: 'A code run wrote it' } : null;

  return Promise.resolve(origin);
}
