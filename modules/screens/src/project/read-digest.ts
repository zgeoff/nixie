import type { PrepareContext } from '@heynixie/kernel';
import type { ScreensScope } from '../types.ts';
import type { NewFile } from './types.ts';

// Keep each source's photo classification when two files have identical bytes.
export function readDigest(
  context: PrepareContext<ScreensScope>,
  file: Pick<NewFile, 'data' | 'originalID'>,
): Promise<string> {
  const sum = new Bun.CryptoHasher('sha256').update(file.data).digest('hex');

  return context.read((tx) => Promise.resolve(tx.fingerprint(`${file.originalID ?? ''}:${sum}`)));
}
