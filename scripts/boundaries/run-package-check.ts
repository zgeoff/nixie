import { join } from 'node:path';
import { collectLockFaults } from './collect-lock-faults.ts';
import { collectPackageFaults } from './collect-package-faults.ts';
import { readLockFolders } from './read-lock-folders.ts';
import { readWorkspacePackages } from './read-workspace-packages.ts';

const root = join(import.meta.dir, '../..');

const packages = await readWorkspacePackages(root);
const lockFolders = await readLockFolders(root);

const faults = [
  ...collectPackageFaults(packages),
  ...collectLockFaults(
    lockFolders,
    packages.map((workspacePackage) => workspacePackage.folder),
  ),
];

for (const fault of faults) {
  process.stderr.write(`${fault}\n`);
}

process.exitCode = faults.length === 0 ? 0 : 1;
