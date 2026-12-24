export const PLACES_FEATURE = 'places';
export const PLACE_SUBJECT_TYPE = 'places.place';
export const PLACE_SHORT_ID_PREFIX = 'plc';
export const PLACE_TABLES = ['places', 'place_removals'] as const;

// The two v1 rules that list your blocked places, and nothing else.
export const V1_BLOCK_RULE_IDS = ['place-blocked', 'place-blocked-personal'] as const;
