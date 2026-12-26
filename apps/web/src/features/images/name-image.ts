import type { ListedImage } from './types.ts';

// What the page calls an image: its name, or else the ID that the assistant uses for it.
export function nameImage(image: Pick<ListedImage, 'name' | 'shortID'>): string {
  return image.name ?? image.shortID;
}
