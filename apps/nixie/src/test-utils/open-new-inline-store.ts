import { writeFile } from 'node:fs/promises';
import { openRootKeyRing } from '@heynixie/store-sqlite';
import type { SqliteStoreOptions, StoreFiles } from '@heynixie/store-sqlite';
import { openInlineStore } from '@heynixie/store-sqlite/test-utils';
import invariant from 'tiny-invariant';

// Install a fixture on the same thread as its queries, with the same private file, writer
// lock and journal that the host reopens. The installer closes the store.
export async function openNewInlineStore(
  files: StoreFiles,
  options: Pick<SqliteStoreOptions, 'log'>,
) {
  const key = openRootKeyRing(files.rootKeyPath);

  invariant(key.kind === 'opened', 'the test root key did not open');

  await writeFile(files.dataPath, '', { mode: 0o600, flag: 'wx' });

  const store = await openInlineStore(files.dataPath, options);

  return { ...key, store };
}
