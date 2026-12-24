import type { FrameAnswer } from '@heynixie/http-surface';
import type { FrameFileParts } from './read-frame-file.ts';

// The bytes of one of the feature's own files, or null once it is gone.
export async function readFileAnswer(
  parts: FrameFileParts,
  fileID: string,
  mediaType?: string,
): Promise<FrameAnswer | null> {
  const found = await parts.screens.files.readOwn({ read: parts.read }, fileID);

  return found.kind === 'read'
    ? { body: found.bytes, mediaType: mediaType ?? found.file.mediaType }
    : null;
}
