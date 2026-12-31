import { readdirSync } from 'node:fs';
import { join } from 'node:path';

const STORE_NAME = /^\d{4}$/u;

// The store that each part wrote in each save, such as 0001/reminders, sorted. The folder is the one
// that holds shapes.txt. Reads at once, so a test file can make one test for each store.
export function listSavedStores(folder: string): readonly string[] {
  return readdirSync(folder)
    .filter((name) => STORE_NAME.test(name))
    .flatMap((name) =>
      readdirSync(join(folder, name), { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => join(name, entry.name)),
    )
    .toSorted();
}
