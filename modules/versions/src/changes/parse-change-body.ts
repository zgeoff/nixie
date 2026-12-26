import type { JsonObject } from '@heynixie/kernel';
import { toJsonBody } from '../json/to-json-body.ts';
import type { VersionsContext } from '../tx/types.ts';

export type ParsedBody<Body> =
  | { readonly kind: 'parsed'; readonly body: Body; readonly sealed: JsonObject }
  | { readonly kind: 'refused'; readonly code: 'invalid-body'; readonly message: string };

// Parses a body before it is sealed, so a version holds only what its schema reads back, and keys
// the schema strips never make two equal bodies differ.
export function parseChangeBody<Body>(
  context: VersionsContext<Body>,
  body: Body,
): ParsedBody<Body> {
  const parsed = context.body.safeParse(body);

  if (!parsed.success) {
    return { kind: 'refused', code: 'invalid-body', message: parsed.error.message };
  }

  return { kind: 'parsed', body: parsed.data, sealed: toJsonBody(parsed.data) };
}
