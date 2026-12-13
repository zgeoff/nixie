import type { ToolImage, ToolRun } from '@heynixie/tools/definition';
import { fitFetchedImage } from '../fetch/fit-fetched-image';

export interface ShownImage {
  // the picture for the model, or null when the session's caps leave no room for it
  readonly image: ToolImage | null;
}

// Passes the picture through the fit and the reservation that a fetched image takes. A call that
// holds room for its picture names the hold in `heldKey`, and the hold goes in the same synchronous
// step that reserves the picture, so a call beside it cannot take the room in between.
export async function showImage(
  run: ToolRun,
  png: Uint8Array,
  longEdge: number,
  heldKey?: string,
): Promise<ShownImage> {
  const reserve = run.session?.reserveImages;

  if (reserve === undefined) {
    return { image: null };
  }

  const fitted = await fitFetchedImage(png, longEdge);

  if (heldKey !== undefined) {
    run.session?.releaseImageRoom?.(heldKey);

    // A draw still returns the stored picture's ID when its preview alone exceeds the
    // request's byte limit. The model receives the preview in padded base64.
    const room = run.session?.readImageRoom?.();

    if (
      room !== undefined &&
      fitted.kind === 'image' &&
      Math.ceil(fitted.image.bytes.length / 3) * 4 > room.bytes
    ) {
      return { image: null };
    }
  }

  return fitted.kind === 'image' && reserve([fitted.image])
    ? { image: fitted.image }
    : { image: null };
}
