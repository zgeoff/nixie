import type { SkillFile } from './types.ts';

export interface PickedFiles {
  // the name of the folder, or null for files that came from none
  readonly folder: string | null;
  readonly files: readonly SkillFile[];

  // the path of each file that isn't text, which a skill can't hold
  readonly leftOut: readonly string[];
}

// The files of a folder that you picked, each by its path inside the folder.
export async function readPickedFiles(picked: readonly File[]): Promise<PickedFiles> {
  const read = await Promise.all(
    picked.map(async (file) => {
      const [folder = '', ...rest] = file.webkitRelativePath.split('/');

      const bytes = await file.arrayBuffer();

      return {
        folder: rest.length === 0 ? null : folder,
        path: rest.length === 0 ? file.name : rest.join('/'),
        text: decodeText(bytes),
      };
    }),
  );

  return {
    folder: read[0]?.folder ?? null,
    files: read.flatMap((file) =>
      file.text === null ? [] : [{ path: file.path, text: file.text }],
    ),
    leftOut: read.filter((file) => file.text === null).map((file) => file.path),
  };
}

function decodeText(bytes: ArrayBuffer): string | null {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}
