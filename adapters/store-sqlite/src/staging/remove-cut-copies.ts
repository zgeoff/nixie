import { readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';

const CUT_COPY = /^\d{12}\.partial$/u;

// Removes each copy that a stopped nixie was writing into the shared folder. Such a copy still holds
// a whole store with its keys, and has no number that a later round would remove it by.
export async function removeCutCopies(shared: string): Promise<void> {
  const names = await readdir(shared);

  for (const name of names.filter((entry) => CUT_COPY.test(entry))) {
    await rm(join(shared, name), { recursive: true, force: true });
  }
}
