import type { OutputOf } from '@heynixie/contract';

// The address of the page.
export interface ImagesSearch {
  // Lists every image, and not only the pinned ones.
  readonly all?: true;

  // the ID of the image that is open
  readonly image?: string;
}

export type ImageList = OutputOf<'images.list'>;

export type ListedImage = ImageList['images'][number];

export type ShownImage = OutputOf<'images.read'>;

export type ImagesSettings = OutputOf<'images.read-settings'>;

export type ImageModel = NonNullable<ImagesSettings['providers'][number]['models']>[number];
