// A wait reaches nothing outside nixie, and a stop takes it back.
export const CHANGES_WAITS = {
  changesData: true,
  undoable: true,
  destinations: [],
  widensAccess: false,
} as const;
