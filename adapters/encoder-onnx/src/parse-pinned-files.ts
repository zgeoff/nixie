import type { PinnedFile } from './read-model-faults.ts';

// The pins travel inside the bundle, so a built image checks its model files without the source.
export function parsePinnedFiles(text: string): readonly PinnedFile[] {
  return text
    .split('\n')
    .filter((line) => line.trim() !== '' && !line.startsWith('#'))
    .map((line) => {
      const [name, , sha256] = line.trim().split(/\s+/u);

      if (name === undefined || sha256 === undefined) {
        throw new Error(`model-files.txt has a bad line: ${line}`);
      }

      return { name, sha256 };
    });
}
