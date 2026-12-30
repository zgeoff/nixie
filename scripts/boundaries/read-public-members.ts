import { collectPublicNames } from './collect-public-names.ts';
import { readExportsMap } from './read-exports-map.ts';
import { readSourceModules } from './read-source-modules.ts';
import type { WorkspacePackage } from './types.ts';

// The public names of each module and lib but the kernel, with the members of the types that the
// package itself declares.
export async function readPublicMembers(
  root: string,
  packages: readonly WorkspacePackage[],
): Promise<string[]> {
  const names: string[] = [];

  // One after the other, because each reads the syntax trees of all that its entries reach.
  for (const workspacePackage of packages) {
    const folder = workspacePackage.folder;
    const group = workspacePackage.group;
    const name = workspacePackage.name;

    if (name === null || folder === 'modules/kernel' || (group !== 'modules' && group !== 'libs')) {
      continue;
    }

    const exportsMap = await readExportsMap(root, folder);

    const entries = exportsMap.filter((entry) => !entry.key.startsWith('./test-utils'));

    const reached = await readSourceModules(
      root,
      entries.map((entry) => entry.file),
    );

    const modules = new Map([...reached].filter(([file]) => file.startsWith(`${folder}/`)));

    names.push(
      ...collectPublicNames({ packageName: name, entries, modules, closedTypes: new Set() }),
    );
  }

  return names;
}
