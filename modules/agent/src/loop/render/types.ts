import type { UnshownReason } from '../state/types.ts';

// What a request reads of a file now, since no record keeps its name.
export interface FileFact {
  // null for a file with no short ID.
  readonly shortID: string | null;

  // null for a file that the thread can no longer open, or whose record can't be read.
  readonly name: string | null;
  readonly gone: 'missing' | 'damaged' | 'unreadable' | null;
}

// A picture that a request carries, or why it can't.
export type ReadPicture =
  | { readonly kind: 'shown'; readonly mediaType: string; readonly data: string }
  | { readonly kind: 'unshown'; readonly reason: UnshownReason };

// What one request shows of the files its records name.
export interface RequestFiles {
  // By file ID.
  readonly facts: ReadonlyMap<string, FileFact>;

  // By the place that toPicturePlace gives, for the pictures that the request has room for.
  readonly pictures: ReadonlyMap<string, ReadPicture>;

  // false for a model that sees no picture at all.
  readonly seesPictures: boolean;
}
