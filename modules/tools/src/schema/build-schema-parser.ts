import { dereference, validate } from '@cfworker/json-schema';
import type { OutputUnit, Schema } from '@cfworker/json-schema';
import type { JsonSchema, SchemaCheck } from '../types';
import { buildRuleText } from './build-rule-text';
import { collectRuleErrors } from './collect-rule-errors';
import { countCodePoints } from './count-code-points';
import { findUnresolvedRef } from './find-unresolved-ref';

// A start registers every tool while a turn calls few, so each schema is read on its first parse.
// cfworker compiles nothing, and each schema keeps its own `$id` lookup, so two copies of one
// schema never collide. A schema with a `$ref` that points nowhere throws on that parse.
export function buildSchemaParser(schema: JsonSchema): (value: unknown) => SchemaCheck {
  const parser: { lookup: Record<string, Schema | boolean> | null } = { lookup: null };
  const names = collectSchemaNames(schema);

  return (value) => {
    parser.lookup ??= buildLookup(schema);

    const result = validate(value, schema, '2020-12', parser.lookup, false);

    return result.valid
      ? { isValid: true }
      : { isValid: false, errors: buildErrorText(collectRuleErrors(result.errors), names, value) };
  };
}

function collectSchemaNames(schema: unknown): ReadonlySet<string> {
  const names = new Set<string>();

  collectNames(schema, names);

  return names;
}

function collectNames(node: unknown, names: Set<string>): void {
  if (Array.isArray(node)) {
    for (const item of node) {
      collectNames(item, names);
    }

    return;
  }

  if (typeof node !== 'object' || node === null) {
    return;
  }

  const entries: readonly (readonly [string, unknown])[] = Object.entries(node);

  for (const [key, child] of entries) {
    if (key === 'properties' && typeof child === 'object' && child !== null) {
      for (const name of Object.keys(child)) {
        names.add(name);
      }
    }

    collectNames(child, names);
  }
}

function buildLookup(schema: JsonSchema): Record<string, Schema | boolean> {
  const lookup = dereference(schema);
  const unresolved = findUnresolvedRef(schema, lookup);

  if (unresolved !== null) {
    throw new Error(`Unresolved $ref "${unresolved}"`);
  }

  return lookup;
}

// A path can hold a key that the call sent, so a name that the schema declares and an array index
// stay in it and any other key reads as *.
function buildErrorText(
  errors: readonly OutputUnit[],
  names: ReadonlySet<string>,
  value: unknown,
): string {
  return errors
    .map((error) => {
      const rawSegments = error.instanceLocation
        .replace(/^#/u, '')
        .split('/')
        .filter((segment) => segment !== '')
        .map((segment) => decodePointerSegment(segment));

      const segments = rawSegments.map((segment) =>
        /^\d+$/u.test(segment) || names.has(segment) ? segment : '*',
      );

      const path = segments.length === 0 ? 'data' : `data/${segments.join('/')}`;

      return `${path} ${buildRuleText(error, findSize(value, rawSegments))}`;
    })
    .join(', ');
}

function decodePointerSegment(segment: string): string {
  return segment.replaceAll('~1', '/').replaceAll('~0', '~');
}

function findSize(value: unknown, segments: readonly string[]): number | null {
  let node = value;

  for (const segment of segments) {
    if (Array.isArray(node)) {
      node = node[Number(segment)];
    } else if (typeof node === 'object' && node !== null) {
      node = new Map(Object.entries(node)).get(segment);
    } else {
      return null;
    }
  }

  if (typeof node === 'string') {
    return countCodePoints(node);
  }

  return Array.isArray(node) ? node.length : null;
}
