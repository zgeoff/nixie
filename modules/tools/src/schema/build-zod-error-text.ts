import { match } from 'ts-pattern';
import type { z } from 'zod';
import type { JsonSchema } from '../types';
import { findSchemaAt } from './find-schema-at';
import { findSize } from './find-size';
import { formatErrorPath } from './format-error-path';
import { formatOverLimit } from './format-over-limit';

type Issue = z.core.$ZodIssue;

interface ErrorInput {
  readonly value: unknown;
  readonly schema: JsonSchema;
  readonly names: ReadonlySet<string>;
}

// The text of a failed check that the model reads: one entry per issue, each the path of the value
// and the rule it broke. The text holds no key and no value that the call sent, so the model reads
// only the rule.
export function buildZodErrorText(issues: readonly Issue[], input: ErrorInput): string {
  const context = { ...input, scope: 0 };

  return issues.flatMap((issue) => formatIssue(issue, [], context)).join(', ');
}

interface ErrorContext {
  readonly value: unknown;

  // the schema that governs the value at `scope`, which is the whole schema until a union branch
  // narrows it
  readonly schema: JsonSchema;
  readonly scope: number;
  readonly names: ReadonlySet<string>;
}

function formatIssue(
  issue: Issue,
  base: readonly string[],
  context: ErrorContext,
): readonly string[] {
  const path = [...base, ...issue.path.map(String)];

  if (isMissing(issue, path, context.value)) {
    const name = path.at(-1) ?? '';

    return [
      `${formatErrorPath(path.slice(0, -1), context.names)} must have required property '${name}'`,
    ];
  }

  if (issue.code === 'invalid_union') {
    return formatUnion(issue, path, context);
  }

  if (issue.code === 'invalid_key') {
    // the key's own issues carry the key, so the entry names only the map that holds it
    return [`${formatErrorPath(path.slice(0, -1), context.names)} has a key name that is invalid`];
  }

  if (issue.code === 'custom' && isKeyChoice(issue)) {
    return formatKeyChoice(issue, path, context);
  }

  const schema = findScopedSchema(path, context) ?? {};
  const where = formatErrorPath(path, context.names);

  // a value of the wrong type fails an enum or a constant too, and the text names both rules
  if (issue.code === 'invalid_value' && !hasDeclaredType(schema, findValue(context.value, path))) {
    return [
      `${where} must be ${formatTypes('', schema)}`,
      `${where} ${formatRule(issue, path, schema, context)}`,
    ];
  }

  const rule = `${where} ${formatRule(issue, path, schema, context)}`;

  return issue.code === 'invalid_type' && hasValueList(schema)
    ? [rule, `${where} ${formatValueRule(schema)}`]
    : [rule];
}

// A required key that the call left out reads as an issue with no value at the key.
function isMissing(issue: Issue, path: readonly string[], value: unknown): boolean {
  if (issue.code === 'unrecognized_keys') {
    return false;
  }

  const name = path.at(-1);
  const parent = findValue(value, path.slice(0, -1));

  return (
    name !== undefined &&
    typeof parent === 'object' &&
    parent !== null &&
    !Array.isArray(parent) &&
    !Object.hasOwn(parent, name)
  );
}

function findValue(value: unknown, path: readonly string[]): unknown {
  let node = value;

  for (const segment of path) {
    if (Array.isArray(node)) {
      node = node[Number(segment)];
    } else if (typeof node === 'object' && node !== null) {
      node = new Map(Object.entries(node)).get(segment);
    } else {
      return undefined;
    }
  }

  return node;
}

// A union lists what each of its branches found wrong, then says that none fit.
function formatUnion(
  issue: z.core.$ZodIssueInvalidUnion,
  path: readonly string[],
  context: ErrorContext,
): readonly string[] {
  const schema = findScopedSchema(path, context);
  const rule = schema?.['oneOf'] === undefined ? 'anyOf' : 'oneOf';
  const options = collectBranches(schema);

  const branches = issue.errors.flatMap((branch, index) =>
    branch.flatMap((inner) =>
      formatIssue(inner, path, {
        ...context,
        schema: options[index] ?? {},
        scope: path.length,
      }),
    ),
  );

  const line =
    rule === 'oneOf' ? 'must match exactly one schema in oneOf' : 'must match a schema in anyOf';

  return [...branches, `${formatErrorPath(path, context.names)} ${line}`];
}

// The schema at a path, read from the schema that governs the value at the context's scope.
function findScopedSchema(path: readonly string[], context: ErrorContext): JsonSchema | null {
  const scoped = findValue(context.value, path.slice(0, context.scope));

  return findSchemaAt(context.schema, path.slice(context.scope), scoped);
}

function collectBranches(schema: JsonSchema | null): readonly JsonSchema[] {
  const found = schema?.['oneOf'] ?? schema?.['anyOf'];
  const branches: readonly unknown[] = Array.isArray(found) ? found : [];

  return branches.filter((branch) => isSchemaObject(branch));
}

function isSchemaObject(value: unknown): value is JsonSchema {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isKeyChoice(issue: z.core.$ZodIssueCustom): boolean {
  return issue.params?.['rule'] === 'anyOf' || issue.params?.['rule'] === 'oneOf';
}

// An object that holds none of the keys a choice names lists each missing key, then the rule.
function formatKeyChoice(
  issue: z.core.$ZodIssueCustom,
  path: readonly string[],
  context: ErrorContext,
): readonly string[] {
  const where = formatErrorPath(path, context.names);
  const names: unknown = issue.params?.['names'];
  const held: unknown = issue.params?.['held'];

  const missing =
    held === 0 && Array.isArray(names)
      ? names.map((name) => `${where} must have required property '${String(name)}'`)
      : [];

  const rule =
    issue.params?.['rule'] === 'oneOf'
      ? 'must match exactly one schema in oneOf'
      : 'must match a schema in anyOf';

  return [...missing, `${where} ${rule}`];
}

function hasDeclaredType(schema: JsonSchema, value: unknown): boolean {
  const declared = schema['type'];

  if (typeof declared !== 'string' && !Array.isArray(declared)) {
    return true;
  }

  const found = describeType(value);

  return (Array.isArray(declared) ? declared : [declared]).some(
    (type) => type === found || (type === 'number' && found === 'integer'),
  );
}

function describeType(value: unknown): string {
  if (value === null) {
    return 'null';
  }

  if (Array.isArray(value)) {
    return 'array';
  }

  if (typeof value === 'number') {
    return Number.isInteger(value) ? 'integer' : 'number';
  }

  return typeof value;
}

const typeNames: Readonly<Record<string, string>> = { int: 'integer', nan: 'number' };

// The schema names the types of a nullable field, which the issue's expected type leaves out.
function formatTypes(expected: string, schema: JsonSchema): string {
  const declared = schema['type'];

  if (typeof declared === 'string') {
    return declared;
  }

  if (Array.isArray(declared)) {
    return declared.join(',');
  }

  return typeNames[expected] ?? expected;
}

function formatRule(
  issue: Issue,
  path: readonly string[],
  schema: JsonSchema,
  context: ErrorContext,
): string {
  return match(issue)
    .with({ code: 'invalid_type' }, (found) => `must be ${formatTypes(found.expected, schema)}`)
    .with({ code: 'invalid_value' }, () => formatValueRule(schema))
    .with({ code: 'unrecognized_keys' }, () => 'must NOT have additional properties')
    .with({ code: 'too_small' }, (found) => formatTooSmall(found))
    .with({ code: 'too_big' }, (found) => formatTooBig(found, findSize(context.value, path)))
    .with({ code: 'invalid_format' }, (found) => formatFormat(found, schema))
    .with({ code: 'not_multiple_of' }, (found) => `must be multiple of ${String(found.divisor)}`)
    .with({ code: 'custom' }, (found) => formatCustom(found))
    .otherwise(() => 'is invalid');
}

function formatValueRule(schema: JsonSchema): string {
  return schema['const'] === undefined
    ? 'must be equal to one of the allowed values'
    : 'must be equal to constant';
}

function formatTooSmall(issue: z.core.$ZodIssueTooSmall): string {
  const minimum = String(issue.minimum);

  if (issue.origin === 'string') {
    return `must NOT have fewer than ${minimum} characters`;
  }

  if (issue.origin === 'array' || issue.origin === 'set') {
    return `must NOT have fewer than ${minimum} items`;
  }

  return `must be ${issue.inclusive === false ? '>' : '>='} ${minimum}`;
}

function formatTooBig(issue: z.core.$ZodIssueTooBig, size: number | null): string {
  const maximum = String(issue.maximum);

  if (issue.origin === 'string' || issue.origin === 'array' || issue.origin === 'set') {
    const unit = issue.origin === 'string' ? 'characters' : 'items';

    return size === null
      ? `must NOT have more than ${maximum} ${unit}`
      : formatOverLimit(size, Number(issue.maximum), unit);
  }

  return `must be ${issue.inclusive === false ? '<' : '<='} ${maximum}`;
}

const formatNames: Readonly<Record<string, string>> = { datetime: 'date-time' };

function formatFormat(issue: z.core.$ZodIssueInvalidStringFormat, schema: JsonSchema): string {
  if (issue.format === 'regex') {
    const pattern = schema['pattern'];

    return typeof pattern === 'string'
      ? `must match pattern "${pattern}"`
      : 'must match its pattern';
  }

  return `must match format "${formatNames[issue.format] ?? issue.format}"`;
}

// A refinement of nixie's own names its rule in `params`, and says nothing of the value.
function formatCustom(issue: z.core.$ZodIssueCustom): string {
  const rule: unknown = issue.params?.['rule'];

  if (rule === 'uniqueItems') {
    const first: unknown = issue.params?.['first'];
    const second: unknown = issue.params?.['second'];

    return typeof first === 'number' && typeof second === 'number'
      ? `must NOT have duplicate items (items ## ${first} and ${second} are identical)`
      : 'must NOT have duplicate items';
  }

  if (rule === 'not') {
    return 'must NOT be valid';
  }

  if (rule === 'minProperties' || rule === 'maxProperties') {
    const word = rule === 'minProperties' ? 'fewer' : 'more';

    return `must NOT have ${word} than ${String(issue.params?.['limit'])} properties`;
  }

  return issue.message;
}

function hasValueList(schema: JsonSchema): boolean {
  return schema['enum'] !== undefined || schema['const'] !== undefined;
}
