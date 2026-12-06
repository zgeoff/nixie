import type { Schema } from '@cfworker/json-schema';

type Lookup = Readonly<Record<string, Schema | boolean>>;

// cfworker meets a `$ref` only when a value reaches it, and the registry has to refuse a form whose
// schema cannot resolve one before a call does. Returns the first `$ref` that the lookup, which
// `dereference` built from the schema, does not hold, or null.
export function findUnresolvedRef(node: unknown, lookup: Lookup): string | null {
  if (Array.isArray(node)) {
    return findInEach(node, lookup);
  }

  if (typeof node !== 'object' || node === null) {
    return null;
  }

  const entries: readonly (readonly [string, unknown])[] = Object.entries(node);

  const target: unknown = new Map(entries).get('$ref');

  if (typeof target === 'string' && !isResolved(node, target, lookup)) {
    return target;
  }

  for (const [key, child] of entries) {
    const found = findInChild(key, child, lookup);

    if (found !== null) {
      return found;
    }
  }

  return null;
}

function findInEach(nodes: readonly unknown[], lookup: Lookup): string | null {
  for (const node of nodes) {
    const found = findUnresolvedRef(node, lookup);

    if (found !== null) {
      return found;
    }
  }

  return null;
}

// dereference stores the absolute address of a `$ref` on the schema, out of sight of Object.keys.
function isResolved(node: object, ref: string, lookup: Lookup): boolean {
  const absolute: unknown = Object.getOwnPropertyDescriptor(node, '__absolute_ref__')?.value;

  return (typeof absolute === 'string' ? lookup[absolute] : lookup[ref]) !== undefined;
}

const dataKeywords: ReadonlySet<string> = new Set(['const', 'default', 'enum', 'examples']);

const schemaMapKeywords: ReadonlySet<string> = new Set([
  '$defs',
  'definitions',
  'dependentSchemas',
  'patternProperties',
  'properties',
]);

function findInChild(key: string, child: unknown, lookup: Lookup): string | null {
  if (schemaMapKeywords.has(key) && typeof child === 'object' && child !== null) {
    return findInEach(Object.values(child), lookup);
  }

  return dataKeywords.has(key) ? null : findUnresolvedRef(child, lookup);
}
