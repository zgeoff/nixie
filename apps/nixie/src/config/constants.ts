// A value nixie can't read stays in the parsed settings as this marker, so each command refuses only
// the settings it reads, in its own order and words.
export const INVALID_SETTING: unique symbol = Symbol('invalid setting');
