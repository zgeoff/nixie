// How many of the next times a result reads back.
export const SHOWN_TIMES = 3;

// No operation puts a moved time back where the schedule had it.
export const MOVES_TIME = {
  changesData: true,
  undoable: false,
  destinations: [],
  widensAccess: false,
} as const;
