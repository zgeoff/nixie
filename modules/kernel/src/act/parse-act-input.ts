import type { JsonValue } from '../core-tier/types.ts';
import type { AnyOperation, Issue } from '../types.ts';
import { freezeDeep } from './freeze-deep.ts';
import { parsePlainData } from './parse-plain-data.ts';

export type ActInput =
  | { readonly kind: 'parsed'; readonly value: unknown; readonly plain: JsonValue }
  | { readonly kind: 'invalid'; readonly issues: readonly Issue[] };

// Holds the input to its schema alone: the operation's check reads the store, so it runs apart. The
// policy judges, and apply runs, the same frozen value. The record keeps the plain copy, so an
// answered question parses it again exactly as the caller sent it.
export function parseActInput(operation: AnyOperation, input: unknown): ActInput {
  const plain = parsePlainData(input);

  if (plain.kind === 'invalid') {
    return { kind: 'invalid', issues: [{ path: [], message: plain.issue }] };
  }

  const parsed = operation.input.safeParse(plain.input);

  if (!parsed.success) {
    return {
      kind: 'invalid',
      issues: parsed.error.issues.map((issue) => ({
        path: issue.path.filter((key) => typeof key !== 'symbol'),
        message: issue.message,
        code: issue.code,
      })),
    };
  }

  return { kind: 'parsed', value: freezeDeep(parsed.data), plain: plain.input };
}
