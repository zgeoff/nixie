import type { OutputOf } from '@heynixie/contract';

export type ListedPlace = OutputOf<'places.list'>['places'][number];
