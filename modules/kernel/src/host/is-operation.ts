import type { AnyOperation } from '../types.ts';

// Whether the value has the parts the kernel calls, since a feature built outside the type check can
// hand over anything.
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
