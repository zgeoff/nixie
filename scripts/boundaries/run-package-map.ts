import { join } from 'node:path';
import { codeLayoutPath, readPackageMap } from './read-package-map.ts';

// Writes the package map into the code layout doc. read-package-map.test.ts fails while it is stale.
const root = join(import.meta.dir, '../..');

const doc = await readPackageMap(root);

if (doc.expected === null) {
  process.stderr.write(
    `${codeLayoutPath} lacks a <!-- generated:packages --> or <!-- generated:edges --> block, each closed by its <!-- end generated:… --> marker; add both\n`,
  );

  process.exitCode = 1;
} else {
  await Bun.write(join(root, codeLayoutPath), doc.expected);
}
