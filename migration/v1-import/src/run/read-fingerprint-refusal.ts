import { lstatSync } from 'node:fs';
import { join } from 'node:path';
import { readFileSHA256 } from '../source/read-file-sha256.ts';
import type { Fingerprint, Refusal } from '../types.ts';
import { pickFingerprintRefusal } from './pick-fingerprint-refusal.ts';

// SQLite keeps committed writes in these files until a checkpoint, where a hash of the database
// files cannot see them.
const journalSuffixes = ['-wal', '-journal'];

// Hashes both database files in the folder and compares them with the operator's fingerprint. A
// journal that holds writes means the source changed even when both hashes still match.
export async function readFingerprintRefusal(
  directory: string,
  fingerprint: Fingerprint,
): Promise<Refusal | null> {
  const journals = ['nixie.db', 'keys.db'].flatMap((name) =>
    journalSuffixes
      .map((suffix) => `${name}${suffix}`)
      .filter(
        (journal) =>
          (lstatSync(join(directory, journal), { throwIfNoEntry: false })?.size ?? 0) > 0,
      ),
  );

  if (journals.length > 0) {
    return {
      code: 'fingerprint-mismatch',
      detail: `${journals.join(' and ')} hold writes the fingerprint misses; stop whatever opened the source, start and stop v1 once so it checkpoints, and take a new fingerprint`,
    };
  }

  const hashes = {
    nixieDB: await readFileSHA256(join(directory, 'nixie.db')),
    keysDB: await readFileSHA256(join(directory, 'keys.db')),
  };

  return pickFingerprintRefusal(hashes, fingerprint);
}
