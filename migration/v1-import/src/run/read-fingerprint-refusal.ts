import { join } from 'node:path';
import { readFileSHA256 } from '../source/read-file-sha256.ts';
import type { Fingerprint, Refusal } from '../types.ts';
import { pickFingerprintRefusal } from './pick-fingerprint-refusal.ts';

// Hashes both database files in the folder and compares them with the operator's fingerprint.
export async function readFingerprintRefusal(
  directory: string,
  fingerprint: Fingerprint,
): Promise<Refusal | null> {
  const hashes = {
    nixieDB: await readFileSHA256(join(directory, 'nixie.db')),
    keysDB: await readFileSHA256(join(directory, 'keys.db')),
  };

  return pickFingerprintRefusal(hashes, fingerprint);
}
