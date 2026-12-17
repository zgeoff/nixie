import { getDataFilePath } from '@heynixie/log/storage';
import type { SourceFingerprint } from '../types';
import { readFileDigest } from './read-file-digest';

export async function readSourceDigests(dataDir: string): Promise<SourceFingerprint> {
  const nixie = await readFileDigest(getDataFilePath(dataDir, 'nixie.db'));
  const keys = await readFileDigest(getDataFilePath(dataDir, 'keys.db'));

  return { 'nixie.db': nixie, 'keys.db': keys };
}
