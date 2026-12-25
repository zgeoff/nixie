import type { PrepareContext } from '@heynixie/kernel';
import type { ScreensScope } from '../types.ts';
import type { WidgetImage } from '../widgets/constants.ts';
import { buildEditRefusal } from './build-edit-refusal.ts';
import { readDigest } from './read-digest.ts';
import { readHeldID } from './read-held-id.ts';
import { stageCopy } from './stage-copy.ts';
import type { ProjectParts, RefusedEdit, StagedCopy } from './types.ts';

export interface ImagesRequest {
  readonly widgetID: string | null;
  readonly held: readonly WidgetImage[];
  readonly wanted: readonly string[];
}

export type StagedImages =
  | {
      readonly kind: 'staged';
      readonly images: readonly WidgetImage[];
      readonly added: readonly StagedCopy[];
    }
  | RefusedEdit;

// Copies each picture that the manifest newly declares, unless an older revision holds its copy.
export async function stageImages(
  context: PrepareContext<ScreensScope>,
  parts: ProjectParts,
  request: ImagesRequest,
): Promise<StagedImages> {
  const images: WidgetImage[] = [];
  const added: StagedCopy[] = [];

  for (const originalID of new Set(request.wanted)) {
    const held = request.held.find((image) => image.originalID === originalID);

    if (held !== undefined) {
      images.push(held);
      continue;
    }

    const read = await parts.files.readBytes(context, originalID);

    if (read.kind !== 'read' || !read.file.mediaType.startsWith('image/')) {
      return buildEditRefusal({ kind: 'no-original', fileID: originalID });
    }

    const file = {
      path: read.file.name,
      mediaType: read.file.mediaType,
      data: read.bytes,
      originalID,
    };

    const digest = await readDigest(context, file);
    let fileID = await readHeldID(context, request.widgetID, digest);

    if (fileID === null) {
      const copy = await stageCopy(context, parts, file, digest);

      added.push(copy);

      fileID = copy.fileID;
    }

    images.push({ originalID, fileID, bytes: read.bytes.byteLength });
  }

  return { kind: 'staged', images, added };
}
