import { encodePng } from './encode-png';
import type { ImageDimensions } from './image-size';
import { readPngPixels } from './read-png-pixels';

// Scales the picture to fit inside the canvas and centres it on transparent pixels, so a picture
// of any shape becomes an image of a size the providers draw at. Returns null for a PNG whose
// pixels this cannot read.
export async function padPng(png: Uint8Array, canvas: ImageDimensions): Promise<Uint8Array | null> {
  const fitted = await new Bun.Image(png)
    .resize(canvas.width, canvas.height, { fit: 'inside' })
    .png()
    .bytes();

  const pixels = readPngPixels(fitted);

  if (pixels === null) {
    return null;
  }

  const stride = canvas.width * 4;

  const rgba = new Uint8Array(stride * canvas.height);

  const left = Math.floor((canvas.width - pixels.width) / 2);
  const top = Math.floor((canvas.height - pixels.height) / 2);

  for (let row = 0; row < pixels.height; row += 1) {
    const from = row * pixels.width * 4;
    const to = (top + row) * stride + left * 4;

    rgba.set(pixels.rgba.subarray(from, from + pixels.width * 4), to);
  }

  return encodePng({ width: canvas.width, height: canvas.height, rgba });
}
