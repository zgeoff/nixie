import type { OutputUnit } from '@cfworker/json-schema';
import invariant from 'tiny-invariant';

// Reduces the errors that cfworker lists to the ones that say what is wrong with the value. An
// extra property that the schema refuses outright keeps one line, on the object that holds it.
export function collectRuleErrors(errors: readonly OutputUnit[]): OutputUnit[] {
  const collected: OutputUnit[] = [];

  collectRange(errors, 0, errors.length, collected);

  return collected;
}

// These keywords say what failed in one line, and the errors of the schema they ran on, which
// carry a key or an item the call sent, add nothing to it.
const summaryKeywords: ReadonlySet<string> = new Set(['contains', 'propertyNames']);

// The line for these reads after the errors that explain it.
const trailingKeywords: ReadonlySet<string> = new Set(['anyOf', 'oneOf', 'if']);

const extraPropertyKeywords: ReadonlySet<string> = new Set([
  'additionalProperties',
  'unevaluatedProperties',
]);

// Walks the errors from `start` up to `end` by index, with no copy of the list, so a long list
// costs time in step with its length.
function collectRange(
  errors: readonly OutputUnit[],
  start: number,
  end: number,
  collected: OutputUnit[],
): void {
  let index = start;

  while (index < end) {
    const error = errors[index];

    invariant(error !== undefined, 'an index below the end holds an error');

    if (summaryKeywords.has(error.keyword)) {
      collected.push(error);

      index = getChildrenEnd(errors, error, index + 1, end);
    } else if (trailingKeywords.has(error.keyword)) {
      const childrenEnd = getChildrenEnd(errors, error, index + 1, end);

      if (!hasManyMatches(error)) {
        collectRange(errors, index + 1, childrenEnd, collected);
      }

      collected.push(error);

      index = childrenEnd;
    } else if (extraPropertyKeywords.has(error.keyword)) {
      const next = index + 1 < end ? errors[index + 1] : undefined;
      const isRefused = next !== undefined && isRefusedProperty(error, next);

      if (isRefused) {
        collected.push(error);
      }

      index += isRefused ? 2 : 1;
    } else {
      if (!isContainer(error)) {
        collected.push(error);
      }

      index += 1;
    }
  }
}

// Returns the index after the last error, from `start` on, that sits under `parent`.
function getChildrenEnd(
  errors: readonly OutputUnit[],
  parent: OutputUnit,
  start: number,
  end: number,
): number {
  const prefix = buildChildPrefix(parent);
  let childrenEnd = start;

  while (childrenEnd < end && errors[childrenEnd]?.keywordLocation.startsWith(prefix) === true) {
    childrenEnd += 1;
  }

  return childrenEnd;
}

// The errors of the branch that an `if` took sit under that branch, not under the `if`.
function buildChildPrefix(error: OutputUnit): string {
  if (error.keyword !== 'if') {
    return `${error.keywordLocation}/`;
  }

  const branch = error.error.includes('"else"') ? 'else' : 'then';

  return `${error.keywordLocation.replace(/\/if$/u, '')}/${branch}/`;
}

// A oneOf that more than one schema accepts has no failure of a schema to explain.
function hasManyMatches(error: OutputUnit): boolean {
  return (
    error.keyword === 'oneOf' &&
    Number(/\((?<count>\d+) matches\)/u.exec(error.error)?.groups?.['count']) > 1
  );
}

// A schema of false has no error of its own beyond one at the property, which sits one level below
// the object that the wrapper names.
function isRefusedProperty(wrapper: OutputUnit, next: OutputUnit): boolean {
  if (next.keyword !== 'false') {
    return false;
  }

  const prefix = `${wrapper.instanceLocation}/`;

  return (
    next.instanceLocation.startsWith(prefix) &&
    !next.instanceLocation.slice(prefix.length).includes('/')
  );
}

// These keywords report a failed child on their own line, ahead of the child's real error, so the
// text leaves the line out.
const containerKeywords: ReadonlySet<string> = new Set([
  '$ref',
  '$recursiveRef',
  'allOf',
  'additionalItems',
  'dependentSchemas',
  'items',
  'patternProperties',
  'prefixItems',
  'properties',
  'unevaluatedItems',
]);

function isContainer(error: OutputUnit): boolean {
  return (
    containerKeywords.has(error.keyword) ||
    (error.keyword === 'dependencies' && error.error.includes('dependant schema'))
  );
}
