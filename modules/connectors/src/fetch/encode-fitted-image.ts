import type { FittedImage } from './fit-fetched-image';

const jpegQuality = 85;

export async function encodeFittedImage(
  image: Bun.Image,
  format: 'jpeg' | 'png',
  maxBytes: number,
): Promise<FittedImage> {
  const encoded =
    format === 'png'
      ? await image.png().bytes()
      : await image.jpeg({ quality: jpegQuality }).bytes();

  // A PNG of a photo can stay past the model's limit at the long edge, where a JPEG fits, at the
  // cost of any transparency.
  const fitted =
    encoded.byteLength > maxBytes && format === 'png'
      ? { bytes: await image.jpeg({ quality: jpegQuality }).bytes(), format: 'jpeg' as const }
      : { bytes: encoded, format };

  if (fitted.bytes.byteLength > maxBytes) {
    return { kind: 'unreadable', reason: `past the ${maxBytes} bytes the model takes` };
  }

  return {
    kind: 'image',
    image: { mediaType: `image/${fitted.format}`, bytes: fitted.bytes },
    width: image.width,
    height: image.height,
  };
}
