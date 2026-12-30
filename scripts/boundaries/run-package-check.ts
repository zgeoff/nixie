import { join } from 'node:path';
import { collectLockFaults } from './collect-lock-faults.ts';
import { collectMemberFaults } from './collect-member-faults.ts';
import { collectNameListFaults } from './collect-name-list-faults.ts';
import { collectPackageFaults } from './collect-package-faults.ts';
import { collectPublicNameFaults } from './collect-public-name-faults.ts';
import { PUBLIC_NAMES_PATH } from './constants.ts';
import { readLockFolders } from './read-lock-folders.ts';
import { readMemberUses } from './read-member-uses.ts';
import { readPublicEntries } from './read-public-entries.ts';
import { readPublicMembers } from './read-public-members.ts';
import { readPublicNames } from './read-public-names.ts';
import { readUnusedNames } from './read-unused-names.ts';
import { readWorkspacePackages } from './read-workspace-packages.ts';

const root = join(import.meta.dir, '../..');

const packages = await readWorkspacePackages(root);
const lockFolders = await readLockFolders(root);

// One after the other, because each run of knip takes a few hundred MB.
const inProduct = await readUnusedNames(root, 'product');
const anywhere = await readUnusedNames(root, 'anywhere');

// Feature authors build on the kernel's names.
const kernelEntries = await readPublicEntries(root, 'modules/kernel');
const kernelNames = await readPublicNames(root);
const publicNames = await readPublicMembers(root, packages);
const memberUses = await readMemberUses(root);

const faults = [
  ...collectPackageFaults(packages),
  ...collectLockFaults(
    lockFolders,
    packages.map((workspacePackage) => workspacePackage.folder),
  ),
  ...collectPublicNameFaults(kernelEntries, { inProduct, anywhere }),
  ...collectNameListFaults(PUBLIC_NAMES_PATH, kernelNames),
  ...collectMemberFaults([...kernelNames.expected, ...publicNames], memberUses),
];

for (const fault of faults) {
  process.stderr.write(`${fault}\n`);
}

process.exitCode = faults.length === 0 ? 0 : 1;
