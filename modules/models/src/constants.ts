// A profile ID is a lowercase slug, as v1 named its profiles.
export const PROFILE_ID_PATTERN = /^[a-z0-9][a-z0-9-]*$/u;

export const CHANGES_MODELS = {
  changesData: true,
  undoable: false,
  destinations: [],
  widensAccess: false,
} as const;

export const READS_MODELS = {
  changesData: false,
  undoable: false,
  destinations: [],
  widensAccess: false,
} as const;
