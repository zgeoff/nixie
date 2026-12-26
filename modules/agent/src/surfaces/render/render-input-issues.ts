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

// The text the model reads for input that failed: one line per issue, each with the field and what
// it takes. It holds no key and no value the call sent, so the model reads only the rule.
export function renderInputIssues(issues: readonly Issue[], input: IssueInput): string {
  const context = { ...input, scope: 0 };
  const lines = issues.flatMap((issue) => formatIssue(issue, [], context));

  return [...new Set(lines)].map((line) => `- ${line}`).join('\n');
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
  const where = formatErrorPath(path, context.names);
  const said = pickSaid(issue, context.names);

  if (said !== null) {
    return [formatSaid(where, said, path)];
  }

  if (isMissing(issue, path, context.value)) {
    return [`${where ?? 'The input'} is missing.`];
  }

  if (issue.code === 'invalid_union') {
    return formatUnion(issue, path, context);
  }

  if (issue.code === 'invalid_key') {
    // the key's own issues carry the key, so the line names only the map that holds it
    const map = formatErrorPath(path.slice(0, -1), context.names);

    return [`A name inside ${map ?? 'the input'} isn't allowed.`];
  }

  const schema = mergeNullable(findScopedSchema(path, context) ?? {});

  if (issue.code === 'unrecognized_keys') {
    return [formatTaken(where, schema)];
  }

  return [`${where ?? 'The input'} ${formatRule(issue, path, schema, context)}.`];
}

const QUOTED = /"(?<inner>[^"]*)"/gu;

// The sentence that the field or the operation has for this issue, or null for the general one. It is
// kept only when each quoted word in it is a name the schema declares, because a message can be built
// from what the call sent. One about an unknown key names the key, so it never counts.
function pickSaid(issue: Issue, names: ReadonlySet<string>): string | null {
  const isOwn = issue.isOwnMessage === true || issue.code === undefined || issue.code === 'custom';

  if (!isOwn || issue.code === 'unrecognized_keys') {
    return null;
  }

  const message = issue.message;
  const quoted = [...message.matchAll(QUOTED)].map((found) => found.groups?.['inner'] ?? '');
  const unquoted = message.replaceAll(QUOTED, '');

  return quoted.every((inner) => names.has(inner)) && !unquoted.includes('"') ? message : null;
}

// A message that goes on from the field's name, such as "is the ID of something else".
const PREDICATE = /^(?:is|must|gives|names|happens|holds|has|needs)\b/u;

function formatSaid(where: string | null, message: string, path: readonly string[]): string {
  const said = /[.!?]$/u.test(message) ? message : `${message}.`;

  if (PREDICATE.test(message)) {
    return `${where ?? 'The input'} ${said}`;
  }

  // A sentence such as "set title to a few words" names its field already.
  const isNamed = path.length === 1 && message.startsWith(`set ${path.join('')} `);

  return where === null || isNamed
    ? `${said.slice(0, 1).toUpperCase()}${said.slice(1)}`
    : `${where}: ${said}`;
}

// A required key that the call left out reads as an issue the schema found with no value at the key.
function isMissing(issue: Issue, path: readonly string[], value: unknown): boolean {
  if (issue.code === undefined || issue.code === 'unrecognized_keys') {
    return false;
  }

  const name = path.at(-1);
  const parent = findValueAt(value, path.slice(0, -1));

  return name !== undefined && isRecord(parent) && !Object.hasOwn(parent, name);
}

// The issues of the branch that fits best. When no branch takes a value of that type at all, the types
// that they do take.
function formatUnion(
  issue: Issue,
  path: readonly string[],
  context: IssueContext,
): readonly string[] {
  const where = formatErrorPath(path, context.names) ?? 'The input';
  const branches = issue.branches ?? [];
  const schema = findScopedSchema(path, context) ?? {};
  const options = collectBranches(schema);

  if (branches.length === 0) {
    const tags = collectTags(path, context);

    return [
      tags.length === 0
        ? `${where} fits none or several of the forms it takes.`
        : `${where} ${formatValues(tags)}.`,
    ];
  }

  if (branches.every((branch) => isWrongType(branch))) {
    // a union of plain types may have no branches, only a list of its types
    const types = (options.length === 0 ? [schema] : options)
      .map((option) => formatTypes('', option))
      .filter((type) => type !== '');

    return [`${where} must be ${joinWords([...new Set(types)], 'or')}.`];
  }

  const [best] = branches
    .map((branch, index) => ({ branch, index, misfit: getMisfit(branch) }))
    .toSorted((left, right) => left.misfit - right.misfit);

  return (best?.branch ?? []).flatMap((inner) =>
    formatIssue(inner, path, {
      ...context,
      schema: options[best?.index ?? 0] ?? {},
      scope: path.length,
    }),
  );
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

// The values that the branches of a tagged union give the field at the path.
function collectTags(path: readonly string[], context: IssueContext): readonly unknown[] {
  const name = path.at(-1);
  const parent = findScopedSchema(path.slice(0, -1), context);

  return collectBranches(parent).flatMap((branch) => {
    const properties = branch['properties'];
    const tag = name !== undefined && isRecord(properties) ? properties[name] : undefined;

    return isRecord(tag) ? listValues(tag) : [];
  });
}

function listValues(schema: SchemaNode): readonly unknown[] {
  if (schema['const'] !== undefined) {
    return [schema['const']];
  }

  return Array.isArray(schema['enum']) ? schema['enum'] : [];
}

// The most names or values that one line lists.
const MAX_LISTED = 20;

function formatValues(values: readonly unknown[]): string {
  const shown = [
    ...new Set(values.map((value) => (typeof value === 'string' ? value : JSON.stringify(value)))),
  ];

  if (shown.length === 0 || shown.length > MAX_LISTED) {
    return 'must be one of the values the tool lists';
  }

  return shown.length === 1 ? `must be ${shown.join('')}` : `must be one of ${shown.join(', ')}`;
}

function isWrongType(branch: readonly Issue[]): boolean {
  return branch.every((issue) => issue.path.length === 0 && issue.code === 'invalid_type');
}

const TYPE_WORDS: Readonly<Record<string, string>> = {
  string: 'text',
  number: 'a number',
  nan: 'a number',
  integer: 'a whole number',
  int: 'a whole number',
  boolean: 'true or false',
  array: 'a list',
  object: 'an object',
  record: 'an object',
};

// The schema names the types of a nullable field, which the issue's expected type leaves out.
function formatTypes(expected: string, schema: SchemaNode): string {
  const declared = collectDeclaredTypes(schema);
  const types = declared.length > 0 ? declared : [expected].filter((type) => type !== '');

  return joinWords([...new Set(types.map((type) => TYPE_WORDS[type] ?? type))], 'or');
}

function collectDeclaredTypes(schema: SchemaNode): readonly string[] {
  const declared = schema['type'];

  if (typeof declared === 'string') {
    return [declared];
  }

  return Array.isArray(declared) ? declared.filter((type) => typeof type === 'string') : [];
}

function joinWords(words: readonly string[], last: 'and' | 'or'): string {
  return words.length < 2
    ? words.join('')
    : `${words.slice(0, -1).join(', ')} ${last} ${String(words.at(-1))}`;
}

// How far a value is from a branch. One of another type, or with another tag, is meant for another
// branch, whatever else is wrong.
function getMisfit(branch: readonly Issue[]): number {
  if (isWrongType(branch)) {
    return 2000;
  }

  return branch.some((issue) => issue.code === 'invalid_value')
    ? 1000 + branch.length
    : branch.length;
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

// The fields that the object at the path takes, which the tool declares.
function formatTaken(where: string | null, schema: SchemaNode): string {
  const subject = where ?? 'This tool';

  const properties = [schema, ...collectBranches(schema)].flatMap((node) =>
    isRecord(node['properties']) ? Object.keys(node['properties']) : [],
  );

  const fields = [...new Set(properties)];

  if (fields.length > MAX_LISTED) {
    return `${subject} takes only the fields it lists.`;
  }

  return fields.length === 0
    ? `${subject} takes no fields.`
    : `${subject} takes only ${joinWords(fields, 'and')}.`;
}

const FORMAT_RULES: Readonly<Record<string, string>> = {
  datetime: 'must be a date and time, such as 2027-01-01T09:00:00Z',
  date: 'must be a date, such as 2027-01-01',
  email: 'must be an email address',
  url: 'must be a web address',
  uuid: 'must be a UUID',
};

function formatRule(
  issue: Issue,
  path: readonly string[],
  schema: SchemaNode,
  context: IssueContext,
): string {
  return match(issue.code)
    .with('invalid_type', () =>
      listValues(schema).length > 0
        ? formatValues(listValues(schema))
        : `must be ${formatTypes(issue.expected ?? '', schema)}`,
    )
    .with('invalid_value', () => formatValues(listValues(schema)))
    .with('too_small', () => formatTooSmall(issue))
    .with('too_big', () => formatTooBig(issue, findSize(context.value, path)))
    .with('invalid_format', () => FORMAT_RULES[issue.format ?? ''] ?? 'has the wrong form')
    .with('not_multiple_of', () => `must be a multiple of ${String(issue.divisor)}`)
    .otherwise(() => "isn't valid");
}

function formatTooSmall(issue: Issue): string {
  const minimum = issue.minimum ?? 0;

  if (issue.origin === 'string') {
    return `must be at least ${formatCount(minimum, 'character')}`;
  }

  if (issue.origin === 'array' || issue.origin === 'set') {
    return `must hold at least ${formatCount(minimum, 'item')}`;
  }

  return issue.inclusive === false
    ? `must be more than ${String(minimum)}`
    : `must be ${String(minimum)} or more`;
}

function formatCount(count: number, unit: 'character' | 'item'): string {
  return `${count.toLocaleString('en-US')} ${unit}${count === 1 ? '' : 's'}`;
}

function formatTooBig(issue: Issue, size: number | null): string {
  const maximum = issue.maximum ?? 0;

  if (issue.origin === 'string' || issue.origin === 'array' || issue.origin === 'set') {
    const unit = issue.origin === 'string' ? 'character' : 'item';

    return size === null
      ? `must ${unit === 'item' ? 'hold' : 'be'} at most ${formatCount(maximum, unit)}`
      : formatOverLimit(size, maximum, `${unit}s`);
  }

  return issue.inclusive === false
    ? `must be less than ${String(maximum)}`
    : `must be ${String(maximum)} or less`;
}

// The length in code points of the string, or in items of the array, at a path of the input.
function findSize(value: unknown, path: readonly string[]): number | null {
  const found = findValueAt(value, path);

  if (typeof found === 'string') {
    return found.match(/./gsu)?.length ?? 0;
  }

  return Array.isArray(found) ? found.length : null;
}
