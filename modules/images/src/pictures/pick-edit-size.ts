import type { ImageSize } from '../types.ts';
import { isImageSize } from './is-image-size.ts';
import { parseImageSize } from './parse-image-size.ts';

// The size an edit is drawn at: the source's own when a provider draws that, or else the one whose
// shape is nearest. The sides are compared on a log scale, so a wide picture is as near a landscape as
// a tall one is a portrait.
export function pickEditSize(stored: string): ImageSize {
  if (isImageSize(stored)) {
    return stored;
  }

  const source = parseImageSize(stored);
  const shape = Math.log(source.width / source.height);
  const landscape = Math.log(1536 / 1024);

  if (shape > landscape / 2) {
    return '1536x1024';
  }

  return shape < -landscape / 2 ? '1024x1536' : '1024x1024';
}
