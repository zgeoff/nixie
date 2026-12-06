import { dereference, validate } from '@cfworker/json-schema';
import type { OutputUnit, Schema } from '@cfworker/json-schema';
import type { JsonSchema, SchemaCheck } from '../types';
import { buildPreparedSchema } from './build-prepared-schema';
import { buildRuleText } from './build-rule-text';
import { collectRuleErrors } from './collect-rule-errors';
import { collectSchemaNames } from './collect-schema-names';
import { decodePointerSegment } from './decode-pointer-segment';
import { findRuleSchema } from './find-rule-schema';
import { findSize } from './find-size';
import { findUnresolvedRef } from './find-unresolved-ref';
import { formatErrorPath } from './format-error-path';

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

      return `${formatErrorPath(rawSegments, checker.names)} ${buildRuleText(error, context)}`;
    })
    .join(', ');
}
