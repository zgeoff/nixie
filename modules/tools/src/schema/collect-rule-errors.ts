import type { OutputUnit } from '@cfworker/json-schema';

// These keywords say what failed in one line, and the errors of the schema they ran on, which
// carry a key or an item the call sent, add nothing to it.
const summaryKeywords: ReadonlySet<string> = new Set(['contains', 'propertyNames']);

// Ajv, whose wording the model has read, puts the line for these after the errors that explain it.
const trailingKeywords: ReadonlySet<string> = new Set(['anyOf', 'oneOf']);

const extraPropertyKeywords: ReadonlySet<string> = new Set([
  'additionalProperties',
  'unevaluatedProperties',
]);

// Reduces the errors that cfworker lists to the ones that say what is wrong with the value. An
// extra property that the schema refuses outright keeps one line, on the object that holds it.
export function collectRuleErrors(errors: readonly OutputUnit[]): OutputUnit[] {
  const collected: OutputUnit[] = [];
  let skipUntil = 0;

  for (const [index, error] of errors.entries()) {
    if (index < skipUntil) {
      continue;
    }

    const rest = errors.slice(index + 1);
    const childCount = countChildren(error, rest);

    if (summaryKeywords.has(error.keyword)) {
      collected.push(error);

      skipUntil = index + 1 + childCount;
    } else if (trailingKeywords.has(error.keyword)) {
      collected.push(...collectRuleErrors(rest.slice(0, childCount)), error);

      skipUntil = index + 1 + childCount;
    } else if (extraPropertyKeywords.has(error.keyword)) {
      const [next] = rest;

      if (next !== undefined && isRefusedProperty(error, next)) {
        collected.push(error);

        skipUntil = index + 2;
      }
    } else if (!isContainer(error)) {
      collected.push(error);
    }
  }

  return collected;
}

function countChildren(error: OutputUnit, rest: readonly OutputUnit[]): number {
  const prefix = `${error.keywordLocation}/`;
  const end = rest.findIndex((child) => !child.keywordLocation.startsWith(prefix));

  return end === -1 ? rest.length : end;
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
