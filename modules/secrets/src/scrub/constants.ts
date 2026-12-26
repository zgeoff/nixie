import type { Mark } from './types.ts';

// The shortest value the scrub looks for, because a letter or two would scrub most of any text.
export const SHORTEST_SCRUBBED_LENGTH = 8;

// What takes the place of a value that no feature named.
export const PLAIN_MARK: Mark = { text: '[secret removed]' };
