import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { plugin } from 'bun';

// Run an import with `bun --preload <this file> …` to give it stop points. When the importer's
// write step loads, its imports of core's staging and of the SQLite store are pointed at wrappers
// that stop at a point named in `V1_IMPORT_STOP_AT`. Without this preload, there are no stop points.
const wrappers: readonly (readonly [string, string])[] = [
  ["'@heynixie/core/import'", JSON.stringify(join(import.meta.dir, 'core-import.ts'))],
  ["'@heynixie/store-sqlite'", JSON.stringify(join(import.meta.dir, 'store-sqlite.ts'))],
];

plugin({
  name: 'v1-import-stop-points',
  setup: (build) => {
    build.onLoad({ filter: /v1-import\/src\/run\/write-target\.ts$/u }, (args) => {
      const source = readFileSync(args.path, 'utf8');

      const contents = wrappers.reduce(
        (text, [specifier, wrapper]) => text.replaceAll(`from ${specifier}`, `from ${wrapper}`),
        source,
      );

      if (contents === source) {
        throw new Error('the write step no longer imports what the stop points wrap');
      }

      return { contents, loader: 'ts' };
    });
  },
});
