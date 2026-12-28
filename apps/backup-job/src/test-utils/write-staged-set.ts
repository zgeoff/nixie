import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { SET_FILES, formatSetName } from '@heynixie/backup-set';
import type { Manifest } from '@heynixie/backup-set';

export interface StagedSetFacts {
  readonly set: number;
  readonly stagedFiles?: readonly string[];

  // The position of the log that the copy holds, which its two files name.
  readonly logSeq: number;

  // The lines of history that the store was on. One line, called first, when left out.
  readonly lines?: Manifest['lines'];

  // Whether files that nixie keeps were gone as it staged the set. None were when left out.
  readonly lacksFiles?: boolean;
}

// Writes a set as nixie stages one, with text in place of the two databases.
export function writeStagedSet(backupDir: string, facts: StagedSetFacts): string {
  const folder = join(backupDir, formatSetName(facts.set));
  const seq = String(facts.logSeq);
  const texts = { [SET_FILES.data]: `data at ${seq}`, [SET_FILES.keys]: `keys at ${seq}` };

  mkdirSync(folder, { recursive: true });

  const manifest: Manifest = {
    format: 1,
    ...(facts.stagedFiles === undefined ? {} : { stagedFiles: facts.stagedFiles }),
    set: facts.set,
    why: 'schedule',
    stagedAtMs: 1000,
    hasFilesFolder: true,
    lacksFiles: facts.lacksFiles ?? false,
    copyID: `copy-${String(facts.set)}`,
    logSeq: facts.logSeq,
    lines: facts.lines ?? [{ lineID: 'first', fromSeq: 0 }],
    copies: ([SET_FILES.data, SET_FILES.keys] as const).map((name) => {
      const text = texts[name] ?? '';

      writeFileSync(join(folder, name), text);

      return {
        name,
        bytes: text.length,
        sha256: new Bun.CryptoHasher('sha256').update(text).digest('hex'),
      };
    }),
  };

  writeFileSync(join(folder, SET_FILES.manifest), JSON.stringify(manifest));
  writeFileSync(join(folder, SET_FILES.complete), '');

  return folder;
}
