import type { OutputOf } from '@heynixie/contract';

export type ListedPlace = OutputOf<'places.list'>['places'][number];

// A place the assistant blocked or took off the list, under the ID of the action that did it.
export interface PlaceNarrowing {
  readonly key: string;
  readonly atMs: number;
  readonly place: string;
  readonly isRemoved: boolean;
}
