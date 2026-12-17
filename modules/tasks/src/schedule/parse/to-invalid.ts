import type { Parsed } from '../../types.ts';

export function toInvalid<Value>(issue: string): Parsed<Value> {
  return { kind: 'invalid', issue };
}
