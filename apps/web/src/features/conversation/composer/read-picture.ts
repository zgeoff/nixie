import invariant from 'tiny-invariant';
import { isHEICPicture } from './is-heic-picture.ts';

// Converts a phone's HEIC picture to a JPEG at full size.
export async function readPicture(file: File): Promise<File> {
  if (!isHEICPicture(file)) {
    return file;
  }

  const bitmap = await createImageBitmap(file);

  try {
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
