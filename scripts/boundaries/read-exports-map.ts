import { join } from 'node:path';
import { isRecord } from '@zgeoff/std';
import type { ExportsMapEntry } from './types.ts';

// Each file that a package's exports map opens to other packages, and none for a package without one.
export async function readExportsMap(root: string, folder: string): Promise<ExportsMapEntry[]> {
  const manifest: unknown = await Bun.file(join(root, folder, 'package.json')).json();

  const exportsMap = isRecord(manifest) ? manifest['exports'] : undefined;
  const entries = isRecord(exportsMap) ? Object.entries(exportsMap) : [];

  return entries.map(([key, path]) => {
    if (typeof path !== 'string') {
      throw new TypeError(`${folder}/package.json gives ${key} more than one file`);
    }

    return { key, file: join(folder, path) };
  });
}
