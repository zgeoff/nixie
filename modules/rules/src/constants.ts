export const RULE_LAPSED_KIND = 'rules.rule-lapsed';

// How often the lapse worker looks for an ask or deny rule that expired.
export const LAPSE_EVERY_MS = 60_000;

// How a rule names a list of places, such as @known. No address or host starts with @ and has no dot.
export const PLACE_LIST_NAME = /^@[a-z][a-z-]*$/u;

// What reading the rules does: nothing.
export const READ_IMPACT = {
  changesData: false,
  undoable: true,
  destinations: [],
  widensAccess: false,
} as const;

// the times a card offers when you put it off, unless the app sets others
export const LATER_TIMES = { afterMinutes: 60, eveningAt: '18:00', morningAt: '08:00' } as const;

// the longest name a rule may have
export const NAME_MAX_CHARS = 120;
