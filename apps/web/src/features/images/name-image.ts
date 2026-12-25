import type { ListedImage } from './types.ts';

// What the page calls an image: its name, or else what it was drawn from.
export function nameImage(image: Pick<ListedImage, 'name' | 'prompt'>): string {
  return image.name ?? image.prompt ?? 'An image with no name';
}
