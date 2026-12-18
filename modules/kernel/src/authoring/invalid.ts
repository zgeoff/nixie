import type { InvalidInput, Issue } from '../types.ts';

// One thing wrong with an action's input, as a check returns it. field is a top-level field, a path to
// a nested one, or [] for the input as a whole.
export function invalid(field: string | Issue['path'], message: string): InvalidInput {
  return { kind: 'invalid', path: typeof field === 'string' ? [field] : field, message };
}
