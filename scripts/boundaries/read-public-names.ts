import { join } from 'node:path';
import { collectPublicNames } from './collect-public-names.ts';
import { PUBLIC_NAMES_PATH } from './constants.ts';
import { readExportsMap } from './read-exports-map.ts';
import { readSourceModules } from './read-source-modules.ts';
import type { PublicNames } from './types.ts';

// The types that the kernel's own types name, and whose members nobody writes or reads by name there
const closedTypes = new Set([
  // the scope of the kernel's own operations, with the tables that no feature can read
  'modules/kernel/src/host/types.ts KernelScope',

  // what the kernel gives a kit when a host starts
  'modules/kernel/src/types.ts KitBinding',

  // the event log and the store, which other packages declare and the kernel only passes on
  'modules/events/src/types.ts EventLog',
  'modules/storage/src/types.ts Store',
  'modules/storage/src/types.ts WriteTransaction',
]);

// The list of the kernel's public names as it stands, and as the code has them.
export async function readPublicNames(root: string): Promise<PublicNames> {
  const list = Bun.file(join(root, PUBLIC_NAMES_PATH));

  const isPresent = await list.exists();

  const text = isPresent ? await list.text() : '';

  const entries = await readExportsMap(root, 'modules/kernel');

  const modules = await readSourceModules(
    root,
    entries.map((entry) => entry.file),
  );

  return {
    listed: text.split('\n').filter((line) => line !== ''),
    expected: collectPublicNames({
      packageName: '@heynixie/kernel',
      entries,
      modules,
      closedTypes,
    }),
  };
}
