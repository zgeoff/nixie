import type { Issue } from '@heynixie/kernel';
import { isRecord } from '@zgeoff/std';
import { match } from 'ts-pattern';
import type { SchemaNode } from '../../words/types.ts';
import { findSchemaAt } from '../schema/find-schema-at.ts';
import { findValueAt } from '../schema/find-value-at.ts';
import { formatErrorPath } from './format-error-path.ts';
import { formatOverLimit } from './format-over-limit.ts';

export interface IssueInput {
  // The input as the model sent it, before its short IDs and times were translated.
  readonly value: unknown;

  // The input schema as the model reads it.
  readonly schema: SchemaNode;

  // The names the schema declares, the only words from a call the text may repeat.
  readonly names: ReadonlySet<string>;
}

// The text the model reads for input that failed: one entry per issue, each the path of the value
// and the rule it broke. It holds no key and no value the call sent, so the model reads only the
// rule.
export function renderInputIssues(issues: readonly Issue[], input: IssueInput): string {
  const context = { ...input, scope: 0 };

  return issues.flatMap((issue) => formatIssue(issue, [], context)).join(', ');
}

interface IssueContext extends IssueInput {
  // The schema governs the value at this depth of the path, which is the whole input until a union
  // branch narrows it.
  readonly scope: number;
}

function formatIssue(
  issue: Issue,
  base: readonly string[],
  context: IssueContext,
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

  const schema = mergeNullable(findScopedSchema(path, context) ?? {});
  const where = formatErrorPath(path, context.names);

  // a value of the wrong type fails an enum or a constant too, and the text names both rules
  if (
    issue.code === 'invalid_value' &&
    !hasDeclaredType(schema, findValueAt(context.value, path))
  ) {
    return [`${where} must be ${formatTypes('', schema)}`, `${where} ${formatValueRule(schema)}`];
  }

  const rule = `${where} ${formatRule(issue, path, schema, context)}`;

  return issue.code === 'invalid_type' && hasValueList(schema)
    ? [rule, `${where} ${formatValueRule(schema)}`]
    : [rule];
}

// A required key that the call left out reads as an issue the schema found with no value at the
// key. An issue from the operation's own check names its field whether or not the call sent it.
function isMissing(issue: Issue, path: readonly string[], value: unknown): boolean {
  if (issue.code === undefined || issue.code === 'unrecognized_keys') {
    return false;
  }

  const name = path.at(-1);
  const parent = findValueAt(value, path.slice(0, -1));

  return name !== undefined && isRecord(parent) && !Object.hasOwn(parent, name);
}

// A union lists what each of its branches found wrong, then says that none fit.
function formatUnion(
  issue: Issue,
  path: readonly string[],
  context: IssueContext,
): readonly string[] {
  const schema = findScopedSchema(path, context);
  const rule = schema?.['oneOf'] === undefined ? 'anyOf' : 'oneOf';
  const options = collectBranches(schema);

  const branches = (issue.branches ?? []).flatMap((branch, index) =>
    branch.flatMap((inner) =>
      formatIssue(inner, path, { ...context, schema: options[index] ?? {}, scope: path.length }),
    ),
  );

  const line =
    rule === 'oneOf' ? 'must match exactly one schema in oneOf' : 'must match a schema in anyOf';

  return [...branches, `${formatErrorPath(path, context.names)} ${line}`];
}

// The schema at a path, read from the schema that governs the value at the context's scope.
function findScopedSchema(path: readonly string[], context: IssueContext): SchemaNode | null {
  const scoped = findValueAt(context.value, path.slice(0, context.scope));

  return findSchemaAt(context.schema, path.slice(context.scope), scoped);
}

function collectBranches(schema: SchemaNode | null): readonly SchemaNode[] {
  const found = schema?.['oneOf'] ?? schema?.['anyOf'];
  const branches: readonly unknown[] = Array.isArray(found) ? found : [];

  return branches.filter((branch) => isRecord(branch));
}

// zod writes a field that may be null as an anyOf of the field and null. The issue's words read it
// as the field with a list of types, so its pattern, constant and options stay in reach.
function mergeNullable(schema: SchemaNode): SchemaNode {
  const branches = collectBranches(schema);
  const [field, empty] = branches;

  if (
    schema['anyOf'] === undefined ||
    branches.length !== 2 ||
    field === undefined ||
    typeof field['type'] !== 'string' ||
    empty?.['type'] !== 'null'
  ) {
    return schema;
  }

  return { ...field, type: [field['type'], 'null'] };
}

function hasDeclaredType(schema: SchemaNode, value: unknown): boolean {
  const declared = collectDeclaredTypes(schema);

  if (declared.length === 0) {
    return true;
  }

  const found = describeType(value);

  return declared.some((type) => type === found || (type === 'number' && found === 'integer'));
}

function collectDeclaredTypes(schema: SchemaNode): readonly string[] {
  const declared = schema['type'];

  if (typeof declared === 'string') {
    return [declared];
  }

  return Array.isArray(declared) ? declared.filter((type) => typeof type === 'string') : [];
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

const TYPE_NAMES: Readonly<Record<string, string>> = { int: 'integer', nan: 'number' };

// The schema names the types of a nullable field, which the issue's expected type leaves out.
function formatTypes(expected: string, schema: SchemaNode): string {
  const declared = collectDeclaredTypes(schema);

  return declared.length > 0 ? declared.join(',') : (TYPE_NAMES[expected] ?? expected);
}

function formatValueRule(schema: SchemaNode): string {
  return schema['const'] === undefined
    ? 'must be equal to one of the allowed values'
    : 'must be equal to constant';
}

function formatRule(
  issue: Issue,
  path: readonly string[],
  schema: SchemaNode,
  context: IssueContext,
): string {
  return match(issue.code)
    .with('invalid_type', () => `must be ${formatTypes(issue.expected ?? '', schema)}`)
    .with('invalid_value', () => formatValueRule(schema))
    .with('unrecognized_keys', () => 'must NOT have additional properties')
    .with('too_small', () => formatTooSmall(issue))
    .with('too_big', () => formatTooBig(issue, findSize(context.value, path)))
    .with('invalid_format', () => formatFormat(issue, schema))
    .with('not_multiple_of', () => `must be multiple of ${String(issue.divisor)}`)
    .with('custom', undefined, () => formatMessage(issue.message, context.names))
    .otherwise(() => 'is invalid');
}

function formatTooSmall(issue: Issue): string {
  const minimum = String(issue.minimum);

  if (issue.origin === 'string') {
    return `must NOT have fewer than ${minimum} characters`;
  }

  if (issue.origin === 'array' || issue.origin === 'set') {
    return `must NOT have fewer than ${minimum} items`;
  }

  return `must be ${issue.inclusive === false ? '>' : '>='} ${minimum}`;
}

function formatTooBig(issue: Issue, size: number | null): string {
  const maximum = String(issue.maximum);

  if (issue.origin === 'string' || issue.origin === 'array' || issue.origin === 'set') {
    const unit = issue.origin === 'string' ? 'characters' : 'items';

    return size === null || issue.maximum === undefined
      ? `must NOT have more than ${maximum} ${unit}`
      : formatOverLimit(size, issue.maximum, unit);
  }

  return `must be ${issue.inclusive === false ? '<' : '<='} ${maximum}`;
}

// The length in code points of the string, or in items of the array, at a path of the input.
function findSize(value: unknown, path: readonly string[]): number | null {
  const found = findValueAt(value, path);

  if (typeof found === 'string') {
    return found.match(/./gsu)?.length ?? 0;
  }

  return Array.isArray(found) ? found.length : null;
}

const FORMAT_NAMES: Readonly<Record<string, string>> = { datetime: 'date-time' };

function formatFormat(issue: Issue, schema: SchemaNode): string {
  if (issue.format === 'regex') {
    const pattern = schema['pattern'];

    return typeof pattern === 'string'
      ? `must match pattern "${pattern}"`
      : 'must match its pattern';
  }

  const format = issue.format ?? '';

  return `must match format "${FORMAT_NAMES[format] ?? format}"`;
}

const QUOTED = /"(?<inner>[^"]*)"/gu;

// A message that a refinement or the operation's own check wrote is kept only when each quoted word
// in it is a name the schema declares, because a message can be built from what the call sent.
function formatMessage(message: string, names: ReadonlySet<string>): string {
  const quoted = [...message.matchAll(QUOTED)].map((found) => found.groups?.['inner'] ?? '');
  const unquoted = message.replaceAll(QUOTED, '');

  return quoted.every((inner) => names.has(inner)) && !unquoted.includes('"')
    ? message
    : 'is invalid';
}

function hasValueList(schema: SchemaNode): boolean {
  return schema['enum'] !== undefined || schema['const'] !== undefined;
}
