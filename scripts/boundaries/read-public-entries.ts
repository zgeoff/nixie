import { join } from 'node:path';
import { readOxcParser } from '@zgeoff/chex/src/test-layout/read-oxc-parser.ts';
import { isRecord } from '@zgeoff/std';
import type { PublicEntry } from './types.ts';

// Each file that the package's exports map opens to other packages.
export async function readPublicEntries(root: string, folder: string): Promise<PublicEntry[]> {
  const parser = await readOxcParser();
  const manifest: unknown = await Bun.file(join(root, folder, 'package.json')).json();

  const exportsMap = isRecord(manifest) ? manifest['exports'] : undefined;
  const entries = isRecord(exportsMap) ? Object.entries(exportsMap) : [];

  return Promise.all(
    entries.map(async ([key, path]) => {
      if (typeof path !== 'string') {
        throw new TypeError(`${folder}/package.json gives ${key} more than one file`);
      }

      const file = join(folder, path);

      const source = await Bun.file(join(root, file)).text();

      const parsed = parser.parseSync(file, source);

      return {
        file,
        isForTests: key === './test-utils',
        hasStar: parsed.module.staticExports.some((statement) =>
          statement.entries.some((entry) => entry.importName.kind.startsWith('All')),
        ),

        // knip reads a tag only in a JSDoc block, whose text starts with the second star
        hasHidingTag: parsed.comments.some((comment) =>
          /^\*[^]*@(?:public|internal|beta|alias)\b/u.test(comment.value),
        ),
      };
    }),
  );
}
