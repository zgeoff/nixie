import type { Files } from '@heynixie/files';
import type { ScreensRead } from '../types.ts';
import type { WidgetVersions } from '../widgets/create-widget-versions.ts';

export interface ProjectReader {
  readonly read: <T>(work: (tx: ScreensRead) => Promise<T>) => Promise<T>;
}

export interface ProjectFileParts {
  readonly files: Pick<Files, 'readOwn'>;
  readonly versions: Pick<WidgetVersions, 'read' | 'subjectType'>;
}

export interface ProjectPath {
  readonly widgetID: string;
  readonly revision: number;
  readonly path: string;
}

export type ProjectFileRead =
  | {
      readonly kind: 'read';
      readonly mediaType: string;
      readonly bytes: Uint8Array<ArrayBuffer>;
    }
  | { readonly kind: 'missing' }
  | { readonly kind: 'damaged' };

// One file of one revision, whoever asks.
export async function readProjectFile(
  context: ProjectReader,
  parts: ProjectFileParts,
  wanted: ProjectPath,
): Promise<ProjectFileRead> {
  const item = { type: parts.versions.subjectType, id: wanted.widgetID };

  const read = await context.read((tx) => parts.versions.read(tx, item, wanted.revision));

  const file =
    read.kind === 'found'
      ? read.item.body.files.find((entry) => entry.path === wanted.path)
      : undefined;

  if (file === undefined) {
    return { kind: 'missing' };
  }

  const found = await parts.files.readOwn(context, file.fileID);

  return found.kind === 'read'
    ? { kind: 'read', mediaType: file.mediaType, bytes: found.bytes }
    : { kind: found.kind };
}
