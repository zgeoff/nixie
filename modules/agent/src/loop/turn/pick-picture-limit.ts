import type { PictureLimit } from '../../types.ts';
import { DEFAULT_PICTURE_LIMIT } from '../constants.ts';

// The smaller of the model's limit and the thread's, or null for a model that sees no pictures. model is
// undefined for one that names no limit, and thread is null for a thread that has none.
export function pickPictureLimit(
  model: PictureLimit | null | undefined,
  thread: PictureLimit | null,
): PictureLimit | null {
  if (model === null) {
    return null;
  }

  const own = model ?? DEFAULT_PICTURE_LIMIT;

  return thread === null
    ? { count: own.count, bytes: own.bytes }
    : { count: Math.min(own.count, thread.count), bytes: Math.min(own.bytes, thread.bytes) };
}
