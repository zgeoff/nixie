import { join } from 'node:path';
import { readOxcParser } from '@zgeoff/chex/src/test-layout/read-oxc-parser.ts';
import { readExportsMap } from './read-exports-map.ts';
import type { PublicEntry } from './types.ts';

// Each file that the package's exports map opens to other packages.
export async function readPublicEntries(root: string, folder: string): Promise<PublicEntry[]> {
  const parser = await readOxcParser();
  const entries = await readExportsMap(root, folder);

  return Promise.all(
    entries.map(async (entry) => {
      const source = await Bun.file(join(root, entry.file)).text();

      const parsed = parser.parseSync(entry.file, source);

      return {
        file: entry.file,
        isForTests: entry.key === './test-utils',
        hasStar: parsed.module.staticExports.some((statement) =>
          statement.entries.some((exported) => exported.importName.kind.startsWith('All')),
        ),

        // knip reads a tag only in a JSDoc block, whose text starts with the second star
        hasHidingTag: parsed.comments.some((comment) =>
          /^\*[^]*@(?:public|internal|beta|alias)\b/u.test(comment.value),
        ),
      };
    }),
  );
}
