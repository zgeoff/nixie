import { MAX_PIXELS } from './constants.ts';
import { encodePNG } from './encode-png.ts';
import { pickPixelBox } from './pick-pixel-box.ts';
import { readPNGRows } from './read-png-rows.ts';
import type { PictureRegion } from './types.ts';

// Cuts one part of a picture out, as a PNG. Bun.Image has no crop, so this reads the pixels itself, off
// the PNG that Bun writes with its rows unfiltered. A part wider than longEdge would be shrunk to it
// anyway, so the whole picture is shrunk first, which keeps the pixels held here few.
export async function cutPicture(
  bytes: Uint8Array,
  region: PictureRegion,
  longEdge: number,
): Promise<Uint8Array> {
  const image = new Bun.Image(bytes, { maxPixels: MAX_PIXELS });

  const size = await image.metadata();

  // a part that reaches past the edge is only as large as what is inside it
  const part = Math.max(
    Math.min(region.width, 1 - region.left) * size.width,
    Math.min(region.height, 1 - region.top) * size.height,
  );

  const scale = Math.min(1, longEdge / part);

  const png = await image
    .resize(
      Math.max(1, Math.round(size.width * scale)),
      Math.max(1, Math.round(size.height * scale)),
    )
    .png({ compressionLevel: 0 })
    .bytes();

  const rows = await readPNGRows(png, (whole) => pickPixelBox(region, whole));

  return encodePNG(rows);
}
