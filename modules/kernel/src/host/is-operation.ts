import type { AnyOperation } from '../types.ts';

// Whether a value has every part an operation needs, for one that gets past the types.
export function isOperation(value: AnyOperation): boolean {
  return (
    typeof value.description === 'string' &&
    value.description.trim() !== '' &&
    typeof value.input.safeParse === 'function' &&
    typeof value.output.safeParse === 'function' &&
    typeof value.impact === 'function' &&
    typeof value.describe === 'function' &&
    typeof value.apply === 'function' &&
    (value.prepare === undefined || typeof value.prepare === 'function')
  );
}
