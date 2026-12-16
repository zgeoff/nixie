import { join } from 'node:path';
import { collectTagFaults } from './collect-tag-faults.ts';
import { readWorkspacePackages } from './read-workspace-packages.ts';

const root = join(import.meta.dir, '../..');

const packages = await readWorkspacePackages(root);

const faults = collectTagFaults(packages);

for (const fault of faults) {
  process.stderr.write(`${fault}\n`);
}

process.exitCode = faults.length === 0 ? 0 : 1;
