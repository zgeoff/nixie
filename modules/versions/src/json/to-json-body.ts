import type { JsonObject } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { isJsonObject } from './is-json-object.ts';

// A body is sealed in an event's payload, so its schema must describe a JSON object.
export function toJsonBody(body: unknown): JsonObject {
  invariant(isJsonObject(body), 'a versioned body must be a JSON object');

  return body;
}
