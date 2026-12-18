import invariant from 'tiny-invariant';
import type { VersionsContext, VersionsReader } from '../tx/types.ts';
import type { ItemRead } from '../types.ts';
import { readManyVersioned } from './read-many-versioned.ts';

// Opens one version's body: the current one, or the version named.
export async function readVersioned<Body>(
  reader: VersionsReader,
  context: VersionsContext<Body>,
  itemID: string,
  version: number | null,
): Promise<ItemRead<Body>> {
  const [read] = await readManyVersioned(reader, context, [{ itemID, version }]);

  invariant(read !== undefined, 'a batch holds a read for each item it was given');

  return read;
}
