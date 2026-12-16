import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';

// The SHA-256 of every file in a folder, by name, to show that a step left the folder as it was.
export async function readTestFolderDigests(directory: string): Promise<Record<string, string>> {
  const names = await readdir(directory);

  const digests: Record<string, string> = {};

  for (const name of names.toSorted()) {
    const bytes = await readFile(join(directory, name));

    digests[name] = createHash('sha256').update(bytes).digest('hex');
  }

  return digests;
}
