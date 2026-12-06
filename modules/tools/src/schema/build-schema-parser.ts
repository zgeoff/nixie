import { dereference, validate } from '@cfworker/json-schema';
import type { OutputUnit, Schema } from '@cfworker/json-schema';
import type { JsonSchema, SchemaCheck } from '../types';
import { buildPreparedSchema } from './build-prepared-schema';
import { buildRuleText } from './build-rule-text';
import { collectRuleErrors } from './collect-rule-errors';
import { countCodePoints } from './count-code-points';
import { decodePointerSegment } from './decode-pointer-segment';
import { findRuleSchema } from './find-rule-schema';
import { findUnresolvedRef } from './find-unresolved-ref';

interface Checker {
  schema: Schema | boolean;
  lookup: Record<string, Schema | boolean>;
  names: ReadonlySet<string>;
}

// A caller may build a parser per value, as a reply to a call does, so one checker serves a schema
// object for as long as it lives.
const checkers = new WeakMap<JsonSchema, Checker>();

// A start registers every tool while a turn calls few, so each schema is read on its first parse.
// cfworker compiles nothing, and each schema object is checked against its own copy, so two copies
// of one schema never collide. A schema that cannot work throws on that parse.
export function buildSchemaParser(schema: JsonSchema): (value: unknown) => SchemaCheck {
  return (value) => {
    const checker = checkers.get(schema) ?? buildChecker(schema);

    checkers.set(schema, checker);

    const result = validate(value, checker.schema, '2020-12', checker.lookup, false);

    return result.valid
      ? { isValid: true }
      : {
          isValid: false,
          errors: buildErrorText(collectRuleErrors(result.errors), value, checker),
        };
  };
}

function buildChecker(schema: JsonSchema): Checker {
  const prepared = buildPreparedSchema(schema);
  const lookup = dereference(prepared.schema);
  const unresolved = findUnresolvedRef(prepared.refNodes, lookup);

  if (unresolved !== null) {
    throw new Error(`Unresolved $ref "${unresolved}"`);
  }

  return { schema: prepared.schema, lookup, names: collectSchemaNames(schema) };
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

// A path can hold a key that the call sent, so a name that the schema declares and an array index
// stay in it and any other key reads as *.
function buildErrorText(errors: readonly OutputUnit[], value: unknown, checker: Checker): string {
  return errors
    .map((error) => {
      const rawSegments = error.instanceLocation
        .replace(/^#/u, '')
        .split('/')
        .filter((segment) => segment !== '')
        .map((segment) => decodePointerSegment(segment));

      const context = {
        size: findSize(value, rawSegments),
        schema: findRuleSchema(checker.schema, checker.lookup, error.keywordLocation),
      };

      const segments = rawSegments.map((segment) =>
        /^\d+$/u.test(segment) || checker.names.has(segment) ? segment : '*',
      );

      const path = segments.length === 0 ? 'data' : `data/${segments.join('/')}`;

      return `${path} ${buildRuleText(error, context)}`;
    })
    .join(', ');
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
