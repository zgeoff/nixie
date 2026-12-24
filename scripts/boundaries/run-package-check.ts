import { join } from 'node:path';
import { collectLockFaults } from './collect-lock-faults.ts';
import { collectPackageFaults } from './collect-package-faults.ts';
import { collectPublicNameFaults } from './collect-public-name-faults.ts';
import { readLockFolders } from './read-lock-folders.ts';
import { readUnusedNames } from './read-unused-names.ts';
import { readWorkspacePackages } from './read-workspace-packages.ts';

const root = join(import.meta.dir, '../..');

const packages = await readWorkspacePackages(root);
const lockFolders = await readLockFolders(root);
const unusedNames = await readUnusedNames(root);

// The kernel's entries, whose names feature authors build on.
const kernelEntries = await Promise.all(
  ['index.ts', 'import/index.ts', 'test-utils/index.ts'].map(async (entry) => {
    const file = `modules/kernel/src/${entry}`;

    return { file, source: await Bun.file(join(root, file)).text() };
  }),
);

const faults = [
  ...collectPackageFaults(packages),
  ...collectLockFaults(
    lockFolders,
    packages.map((workspacePackage) => workspacePackage.folder),
  ),
  ...collectPublicNameFaults(kernelEntries, unusedNames),
];

for (const fault of faults) {
  process.stderr.write(`${fault}\n`);
}

process.exitCode = faults.length === 0 ? 0 : 1;
