import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { SET_FILES, formatSetName } from '@heynixie/backup-set';
import type { Manifest } from '@heynixie/backup-set';

export interface StagedSetFacts {
  readonly set: number;

  // The position of the log that the copy holds, which its two files name.
  readonly logSeq: number;
  readonly lineID?: string;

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
    set: facts.set,
    why: 'schedule',
    stagedAtMs: 1000,
    hasFilesFolder: true,
    lacksFiles: facts.lacksFiles ?? false,
    copyID: `copy-${String(facts.set)}`,
    logSeq: facts.logSeq,
    lines: [{ lineID: facts.lineID ?? 'first', fromSeq: 0 }],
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
