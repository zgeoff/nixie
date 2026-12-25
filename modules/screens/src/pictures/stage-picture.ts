import type { Files } from '@heynixie/files';
import type { PrepareContext } from '@heynixie/kernel';
import type { ScreensScope } from '../types.ts';

export type StagedPicture =
  | { readonly kind: 'staged'; readonly fileID: string; readonly originalID: string }
  | {
      readonly kind: 'refused';
      readonly refusal: { readonly kind: 'no-picture'; readonly fileID: string };
    };

// Copies a picture that whoever asks may open, so the screen draws a copy of its own.
export async function stagePicture(
  context: PrepareContext<ScreensScope>,
  files: Pick<Files, 'readBytes' | 'stage'>,
  originalID: string,
): Promise<StagedPicture> {
  const read = await files.readBytes(context, originalID);

  if (read.kind !== 'read' || !read.file.mediaType.startsWith('image/')) {
    return { kind: 'refused', refusal: { kind: 'no-picture', fileID: originalID } };
  }

  const staged = await files.stage(
    { name: read.file.name, mediaType: read.file.mediaType, bytes: read.bytes },
    context,
  );

  return { kind: 'staged', fileID: staged.staged, originalID };
}
