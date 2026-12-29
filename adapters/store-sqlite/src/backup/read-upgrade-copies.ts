import { readdirSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { COPY_FILES } from '../write-store-copy.ts';
import { parseCopyName } from './parse-copy-name.ts';
import type { CopyName } from './parse-copy-name.ts';
import type { SizedCopy } from './pick-copy-plan.ts';
import { probeUpgradeCopy } from './probe-upgrade-copy.ts';

interface NamedCopy extends CopyName, SizedCopy {
  readonly writtenAtMs: number;
}

// The whole copies beside the store, newest first: by the date of each data file, then, of two written at
// once, the one with more migrations, then the later of two that hold as many. A copy taken after a
// restore of older data holds fewer migrations than one from before it.
export function readUpgradeCopies(dataPath: string): readonly NamedCopy[] {
  const parent = dirname(dataPath);

  return readdirSync(parent)
    .flatMap((name) => {
      const parsed = parseCopyName(basename(dataPath), name);

      if (parsed === null || !probeUpgradeCopy(join(parent, name))) {
        return [];
      }

      const files = Object.values(COPY_FILES).flatMap(
        (file) => statSync(join(parent, name, file), { throwIfNoEntry: false }) ?? [],
      );

      return [
        {
          name,
          ...parsed,

          // What removing it frees, which a volume that compresses makes less than its size.
          bytes: files.reduce((sum, file) => sum + file.blocks * 512, 0),
          writtenAtMs:
            statSync(join(parent, name, COPY_FILES.data), { throwIfNoEntry: false })?.mtimeMs ?? 0,
        },
      ];
    })
    .toSorted(
      (left, right) =>
        right.writtenAtMs - left.writtenAtMs || right.ran - left.ran || right.taken - left.taken,
    );
}
