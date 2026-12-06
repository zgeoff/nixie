import type { Schema } from '@cfworker/json-schema';
import { decodePointerSegment } from './decode-pointer-segment';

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

  for (const segment of segments) {
    node = stepInto(node, segment, lookup);
  }

  return isSchema(node) ? node : null;
}

function stepInto(node: unknown, segment: string, lookup: Lookup): unknown {
  if (Array.isArray(node)) {
    return node[Number(segment)];
  }

  if (!isSchema(node)) {
    return null;
  }

  if (segment === '$ref') {
    return lookup[node['__absolute_ref__'] ?? node.$ref ?? ''];
  }

  return new Map(Object.entries(node)).get(segment);
}

function isSchema(node: unknown): node is Schema {
  return typeof node === 'object' && node !== null && !Array.isArray(node);
}
