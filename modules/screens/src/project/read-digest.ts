import type { PrepareContext } from '@heynixie/kernel';
import type { ScreensScope } from '../types.ts';
import type { NewFile } from './types.ts';

// A copy of a file never shares its bytes with a text that reads the same, so a forget of the original
// takes the copy and nothing else.
export function readDigest(
  context: PrepareContext<ScreensScope>,
  file: Pick<NewFile, 'data' | 'originalID'>,
): Promise<string> {
  const sum = new Bun.CryptoHasher('sha256').update(file.data).digest('hex');

  return context.read((tx) => Promise.resolve(tx.fingerprint(`${file.originalID ?? ''}:${sum}`)));
}
