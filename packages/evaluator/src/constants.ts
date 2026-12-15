// Bounds on the parsed program, on top of the caller's Limits. With no loops or functions,
// every node runs at most once, so these also bound the work between operation calls.
export const MAX_NODES = 2000;
export const MAX_DEPTH = 48;
export const MAX_STRING_LENGTH = 16_384;
export const MAX_DATA_ITEMS = 10_000;
export const MAX_DATA_CHARACTERS = 262_144;
export const MAX_DATA_DEPTH = 64;

export const FORBIDDEN_KEYS: ReadonlySet<string> = new Set([
  '__proto__',
  'constructor',
  'prototype',
]);

export const RESERVED_NAMES: ReadonlySet<string> = new Set(['api', 'undefined']);

export const ALLOWED_BINARY: ReadonlySet<string> = new Set([
  '===',
  '!==',
  '<',
  '<=',
  '>',
  '>=',
  '+',
  '-',
  '*',
  '/',
  '%',
]);

export const ALLOWED_UNARY: ReadonlySet<string> = new Set(['!', '-', '+', 'typeof']);
