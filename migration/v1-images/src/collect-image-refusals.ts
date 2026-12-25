import type { Refusal } from '@heynixie/v1-import/extension';
import type { V1ImagesSource } from './types.ts';

// What makes v1's images unimportable: a row whose tool result is gone from the log. Each refusal says
// how to get past it.
export function collectImageRefusals(source: V1ImagesSource): readonly Refusal[] {
  return source.images
    .filter((image) => !source.calls.has(image.sequence))
    .map((image) => ({
      code: 'image-record-missing',
      detail: `the v1 image ${image.imageID} points at record ${String(image.sequence)}, which the v1 data doesn't hold; restore the v1 data from a backup taken by v1, and import again`,
    }));
}
