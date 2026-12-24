import type { OutputOf } from '@heynixie/contract';

// The address of the page.
export interface ImagesSearch {
  // Lists every image, and not only the pinned ones.
  readonly all?: true;

  // the ID of the image that is open
  readonly image?: string;
}

export type ListedImage = OutputOf<'images.list'>['images'][number];

export type ShownImage = Extract<OutputOf<'images.read'>, { readonly isForgotten: false }>;

export type ImagesSettings = OutputOf<'images.read-settings'>;
