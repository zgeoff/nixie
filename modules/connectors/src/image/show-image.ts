import type { ToolImage } from '@heynixie/tools/definition';
import { fitFetchedImage } from '../fetch/fit-fetched-image';
import { pickImagePreview } from './pick-image-preview';

export async function showImage(
  png: Uint8Array,
  longEdge: number,
  previewBytes?: number,
): Promise<readonly ToolImage[]> {
  const fitted = await fitFetchedImage(png, longEdge);

  const preview = pickImagePreview(fitted, previewBytes);

  return preview === null ? [] : [preview];
}
