import type { Impact } from '@heynixie/kernel';

export const PLACE_SUBJECT_TYPE = 'places.place';
export const PLACE_EVENT_KINDS = ['places.added', 'places.changed', 'places.removed'] as const;

export const READS_PLACES: Impact = {
  changesData: false,
  undoable: true,
  destinations: [],
  widensAccess: false,
};

export const NARROWS_PLACES: Impact = { ...READS_PLACES, changesData: true };
export const WIDENS_PLACES: Impact = { ...NARROWS_PLACES, widensAccess: true };
export const PLACE_TEXT_LIMIT = 500;
export const NAME_LIMIT = 200;
export const WHY_LIMIT = 500;
export const PROPOSED_LIMIT = 20;
