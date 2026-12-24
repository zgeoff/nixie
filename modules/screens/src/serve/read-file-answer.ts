import type { FrameAnswer } from '@heynixie/http-surface';
import type { ServeParts } from './types.ts';

// The bytes of one of the feature's own files, or null once it is gone.
export async function readFileAnswer(
  parts: Pick<ServeParts, 'read' | 'screens'>,
  fileID: string,
  mediaType?: string,
): Promise<FrameAnswer | null> {
  const found = await parts.screens.files.readOwn({ read: parts.read }, fileID);

  return found.kind === 'read'
    ? { body: found.bytes, mediaType: mediaType ?? found.file.mediaType }
    : null;
}
