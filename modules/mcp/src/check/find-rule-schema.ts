import { schemaMapKeyword } from '@cfworker/json-schema';
import type { Schema } from '@cfworker/json-schema';
import { decodePointerSegment } from './decode-pointer-segment.ts';
import { findRefTarget } from './find-ref-target.ts';

type Lookup = Readonly<Record<string, Schema | boolean>>;

// Returns the schema that holds the keyword which a location names, such as the schema with the
// `maxContains` that `#/properties/tide/$ref/maxContains` points at, or null when the path does not
// lead to one. A `$ref` in the path continues in the schema it names, as cfworker reports it.
export function findRuleSchema(
  root: Schema | boolean,
  lookup: Lookup,
  keywordLocation: string,
): Schema | null {
  const segments = keywordLocation
    .replace(/^#/u, '')
    .split('/')
    .filter((segment) => segment !== '')
    .map((segment) => decodePointerSegment(segment))
    .slice(0, -1);

  let node: unknown = root;
  let isNameMap = false;

  for (const segment of segments) {
    // Under `properties` and the like, a segment is a name the schema declares, even a name of `$ref`.
    const isKeyword: boolean = !isNameMap && !Array.isArray(node);

    node = stepInto(node, segment, lookup, isNameMap);
    isNameMap = isKeyword && Object.hasOwn(schemaMapKeyword, segment);
  }

  return isSchema(node) ? node : null;
}

function stepInto(node: unknown, segment: string, lookup: Lookup, isNameMap: boolean): unknown {
  if (Array.isArray(node)) {
    return node[Number(segment)];
  }

  if (!isSchema(node)) {
    return null;
  }

  if (segment === '$ref' && !isNameMap) {
    return lookup[findRefTarget(node) ?? ''];
  }

  return new Map(Object.entries(node)).get(segment);
}

function isSchema(node: unknown): node is Schema {
  return typeof node === 'object' && node !== null && !Array.isArray(node);
}
