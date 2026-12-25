import type { SkillFile } from './types.ts';

export interface PickedFiles {
  // the name of the folder, or null for files that came from none
  readonly folder: string | null;
  readonly files: readonly SkillFile[];

  // the path of each file that isn't text, which a skill can't hold
  readonly leftOut: readonly string[];

  // The path of each file or folder whose name starts with a dot, which a skill can't hold. A folder
  // stands for all that it holds.
  readonly dotPaths: readonly string[];
}

// The files of a folder that you picked, each by its path inside the folder.
export async function readPickedFiles(picked: readonly File[]): Promise<PickedFiles> {
  const placed = picked.map((file) => {
    const [folder = '', ...rest] = file.webkitRelativePath.split('/');
    const path = rest.length === 0 ? file.name : rest.join('/');

    return {
      file,
      folder: rest.length === 0 ? null : folder,
      path,
      dotPath: findDotPath(path),
    };
  });

  // Only the files that a skill can hold are read, because a .git folder can hold thousands.
  const read = await Promise.all(
    placed
      .filter((entry) => entry.dotPath === null)
      .map(async (entry) => {
        const bytes = await entry.file.arrayBuffer();

        return { path: entry.path, text: decodeText(bytes) };
      }),
  );

  const dotPaths = placed.flatMap((entry) => (entry.dotPath === null ? [] : [entry.dotPath]));

  return {
    folder: placed[0]?.folder ?? null,
    files: read.flatMap((file) =>
      file.text === null ? [] : [{ path: file.path, text: file.text }],
    ),
    leftOut: read.filter((file) => file.text === null).map((file) => file.path),
    dotPaths: [...new Set(dotPaths)],
  };
}

// The path up to its first part that starts with a dot, or null for a path with none.
function findDotPath(path: string): string | null {
  const parts = path.split('/');
  const index = parts.findIndex((part) => part.startsWith('.'));

  return index === -1 ? null : parts.slice(0, index + 1).join('/');
}

function decodeText(bytes: ArrayBuffer): string | null {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}
