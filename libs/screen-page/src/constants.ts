export const LAYOUT_LIMITS = { columns: 12, rows: 12, regions: 36 } as const;

// The colours that a region's background takes by name.
export const BACKGROUND_NAMES = [
  'black',
  'white',
  'gray',
  'red',
  'orange',
  'yellow',
  'green',
  'teal',
  'blue',
  'navy',
  'purple',
  'pink',
  'brown',
] as const;

// What a page in a region may send back: the length of an event's name, the size of its data as JSON,
// and how often.
export const TAP_LIMITS = {
  nameChars: 64,
  dataBytes: 2048,
  everyMs: 1000,
  perMinute: 30,
} as const;

// An open page says that it is still there every reportMs, and is forgotten once forgetMs pass.
export const VIEW_TIMES = { reportMs: 40_000, forgetMs: 120_000 } as const;

// The longest text of an error that a page reports.
export const PAGE_ERROR_CHARS = 1000;

// Where the pages and the pictures of a screen are, on nixie's own origin.
export const SCREEN_FILES_PATH = '/rpc/pages/screens/';
