import type { PixelSize } from '../types.ts';
import { encodePNG } from './encode-png.ts';
import { readPNGPixels } from './read-png-pixels.ts';

const PIXEL_BYTES = 4;

// Scales the picture to fit inside the canvas and centres it on transparent pixels, so a picture of
// any shape becomes one of a size that a provider draws at.
export async function padPNG(png: Uint8Array, canvas: PixelSize): Promise<Uint8Array<ArrayBuffer>> {
  const fitted = await new Bun.Image(png)
    .resize(canvas.width, canvas.height, { fit: 'inside' })
    .png()
    .bytes();

  const pixels = readPNGPixels(fitted);
  const stride = canvas.width * PIXEL_BYTES;

  const rgba = new Uint8Array(stride * canvas.height);

  const left = Math.floor((canvas.width - pixels.width) / 2);
  const top = Math.floor((canvas.height - pixels.height) / 2);

  for (let row = 0; row < pixels.height; row += 1) {
    const from = row * pixels.width * PIXEL_BYTES;

    rgba.set(
      pixels.rgba.subarray(from, from + pixels.width * PIXEL_BYTES),
      (top + row) * stride + left * PIXEL_BYTES,
    );
  }

  return encodePNG({ width: canvas.width, height: canvas.height, rgba });
}
