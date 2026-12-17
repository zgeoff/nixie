import type { Parsed } from '@heynixie/core';

export function toInvalid<Value>(issue: string): Parsed<Value> {
  return { kind: 'invalid', issue };
}
