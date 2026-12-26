import { match } from 'ts-pattern';

export interface TestPictureSize {
  readonly width: number;
  readonly height: number;
}

// one red pixel, which the encode stretches to the size asked
const PIXEL_PNG = Uint8Array.fromBase64(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==',
);

export function encodeTestPicture(
  size: TestPictureSize,
  format: 'png' | 'jpeg' | 'webp',
): Promise<Uint8Array> {
  const image = new Bun.Image(PIXEL_PNG).resize(size.width, size.height, { fit: 'fill' });

  return match(format)
    .with('png', () => image.png())
    .with('jpeg', () => image.jpeg())
    .with('webp', () => image.webp())
    .exhaustive()
    .bytes();
}
