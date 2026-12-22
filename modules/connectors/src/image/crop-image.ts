import { imageLimits as modelImageLimits } from '@heynixie/contract';
import type { ImageRegion } from '@heynixie/tools/definition';
import { encodeFittedImage } from '../fetch/encode-fitted-image';
import type { FittedImage } from '../fetch/fit-fetched-image';
import { cropPixels } from './crop-pixels';
import { encodePng } from './encode-png';
import { imageLimits } from './image-limits';
import { readPngPixels } from './read-png-pixels';

// Bun.Image has no crop, so this reads the pixels on the event loop, and scales a picture past the
// import limit down first to bound that time. The part is enlarged because the model sees no more
// detail in a small picture than it saw in the whole one.
export async function cropImage(
  bytes: Uint8Array,
  region: ImageRegion,
  longEdge: number,
): Promise<FittedImage> {
  try {
    const png = await new Bun.Image(bytes, { maxPixels: imageLimits.maxPixels })
      .resize(imageLimits.importLongEdge, imageLimits.importLongEdge, {
        fit: 'inside',
        withoutEnlargement: true,
      })
      .png()
      .bytes();

    const pixels = readPngPixels(png);

    if (pixels === null) {
      return { kind: 'unreadable', reason: 'its pixels cannot be read' };
    }

    const cropped = await encodePng(cropPixels(pixels, region));

    const part = new Bun.Image(cropped);

    return await encodeFittedImage(
      part.resize(longEdge, longEdge, { fit: 'inside' }),
      'png',
      modelImageLimits.bytes,
    );
  } catch (error) {
    return { kind: 'unreadable', reason: error instanceof Error ? error.message : String(error) };
  }
}
