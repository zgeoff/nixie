import invariant from 'tiny-invariant';
import { PICTURE_LIMITS } from './constants.ts';

// The picture as nixie takes it. It throws for one that this browser can't open. A type that nixie
// doesn't take, such as a phone's HEIC, becomes a JPEG at full size, and nixie shrinks every picture.
export async function readPicture(file: File): Promise<File> {
  const bitmap = await createImageBitmap(file);

  try {
    if (PICTURE_LIMITS.types.has(file.type)) {
      return file;
    }

    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);

    const context = canvas.getContext('2d');

    invariant(context, 'the canvas has no 2d context');

    context.drawImage(bitmap, 0, 0);

    const encoded = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.9 });

    return new File([encoded], `${file.name.replace(/\.[^.]+$/u, '')}.jpg`, { type: 'image/jpeg' });
  } finally {
    bitmap.close();
  }
}
