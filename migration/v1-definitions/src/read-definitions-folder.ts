import { readFile, readdir } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { buildV1ContentHash } from './build-v1-content-hash.ts';
import { pickV1DefinitionsFiles } from './pick-v1-definitions-files.ts';
import type { DefinitionsFolder } from './types.ts';

// Reads the owner's definitions folder the way v1's seed read it, and hashes it with and without
// the voice folder. A symlink is never followed, as v1 skipped every symlink inside the folder.
export async function readDefinitionsFolder(path: string | null): Promise<DefinitionsFolder> {
  if (path === null) {
    return { kind: 'absent' };
  }

  const entries = await readdir(path, { recursive: true, withFileTypes: true }).catch(
    (error: unknown) => (error instanceof Error ? error : new Error(String(error))),
  );

  if (entries instanceof Error) {
    return { kind: 'unreadable', path, reason: entries.message };
  }

  const paths = entries
    .filter((entry) => entry.isFile())
    .map((entry) => relative(path, join(entry.parentPath, entry.name)).split(sep).join('/'));

  const wanted = pickV1DefinitionsFiles(paths, { isVoiceOn: true });

  const read = await Promise.all(
    wanted.map(async (file) => {
      const bytes = await readFile(join(path, file));

      return [file, new Uint8Array(bytes)] as const;
    }),
  ).catch((error: unknown) => (error instanceof Error ? error : new Error(String(error))));

  if (read instanceof Error) {
    return { kind: 'unreadable', path, reason: read.message };
  }

  const files = new Map(read);
  const withoutVoice = new Map([...files].filter(([file]) => !file.startsWith('voice/')));

  return {
    kind: 'read',
    path,
    contentHashes: [...new Set([buildV1ContentHash(files), buildV1ContentHash(withoutVoice)])],
    files,
  };
}
