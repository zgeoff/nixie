import { z } from 'zod';
import type { ScreensRead } from '../types.ts';
import { buildPackageDigest } from './build-package-digest.ts';

export interface HeldPackage {
  // such as chart.js@4.4.6
  readonly spec: string;
  readonly fileID: string;
  readonly paths: ReadonlySet<string>;
}

const storedPaths = z.array(z.string());

// Those of the packages that nixie holds, by their name and version.
export async function readPackages(
  tx: ScreensRead,
  specs: readonly string[],
): Promise<ReadonlyMap<string, HeldPackage>> {
  const held = new Map<string, HeldPackage>();

  for (const spec of specs) {
    const row = await tx.db
      .selectFrom('screens_packages')
      .select(['file_id', 'paths'])
      .where('digest', '=', buildPackageDigest(tx, spec))
      .executeTakeFirst();

    if (row !== undefined) {
      const paths = new Set(storedPaths.parse(JSON.parse(row.paths)));

      held.set(spec, { spec, fileID: row.file_id, paths });
    }
  }

  return held;
}
