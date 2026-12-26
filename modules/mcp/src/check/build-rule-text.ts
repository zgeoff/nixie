import type { OutputUnit, Schema } from '@cfworker/json-schema';
import { formatOverLimit } from './format-over-limit.ts';

interface RuleContext {
  // The length in characters or items of the value that the error names, when it has one.
  readonly size: number | null;

  // The schema that holds the failed keyword, when its path leads to one.
  readonly schema: Schema | null;
}

type RuleWriter = (error: OutputUnit, context: RuleContext) => string;

// The text of a rule holds no key and no value that the call sent, so the model reads only the rule.
const ruleWriters: ReadonlyMap<string, RuleWriter> = new Map<string, RuleWriter>([
  ['type', (error) => `must be ${readExpectedTypes(error.error)}`],
  ['enum', () => 'must be equal to one of the allowed values'],
  ['const', () => 'must be equal to constant'],
  ['required', (error) => `must have required property '${readAfter(error.error, 'property')}'`],
  ['dependentRequired', (error) => writeDependency(error.error)],
  ['dependencies', (error) => writeDependency(error.error)],
  ['additionalProperties', () => 'must NOT have additional properties'],
  ['unevaluatedProperties', () => 'must NOT have unevaluated properties'],
  ['false', () => 'boolean schema is false'],
  ['propertyNames', () => 'has a key name that is invalid'],
  ['minItems', (error) => `must NOT have fewer than ${readNumber(error.error, 2)} items`],
  ['maxItems', (error, context) => writeOverLimit(error, context.size, 'items')],
  ['minLength', (error) => `must NOT have fewer than ${readNumber(error.error, 2)} characters`],
  ['maxLength', (error, context) => writeOverLimit(error, context.size, 'characters')],
  ['minProperties', (error) => `must NOT have fewer than ${readNumber(error.error, 1)} properties`],
  ['maxProperties', (error) => `must NOT have more than ${readNumber(error.error, 1)} properties`],
  ['uniqueItems', (error) => writeDuplicates(error.error)],
  ['pattern', (_error, context) => writePattern(context.schema)],
  ['format', (error) => `must match format "${readAfter(error.error, 'format')}"`],
  ['minimum', (error) => `must be >= ${readLastNumber(error.error)}`],
  ['maximum', (error) => `must be <= ${readLastNumber(error.error)}`],
  ['exclusiveMinimum', (error) => `must be > ${readLastNumber(error.error)}`],
  ['exclusiveMaximum', (error) => `must be < ${readLastNumber(error.error)}`],
  ['multipleOf', (error) => `must be multiple of ${readLastNumber(error.error)}`],
  ['anyOf', () => 'must match a schema in anyOf'],
  ['oneOf', () => 'must match exactly one schema in oneOf'],
  ['not', () => 'must NOT be valid'],
  ['contains', (_error, context) => writeContains(context.schema)],
  ['minContains', (_error, context) => writeContains(context.schema)],
  ['maxContains', (_error, context) => writeContains(context.schema)],
  ['if', (error) => `must match "${error.error.includes('"else"') ? 'else' : 'then'}" schema`],
]);

export function buildRuleText(error: OutputUnit, context: RuleContext): string {
  const writer = ruleWriters.get(error.keyword);

  return writer === undefined ? 'is invalid' : writer(error, context);
}

function readExpectedTypes(message: string): string {
  const expected = /Expected "(?<types>.*)"\.$/su.exec(message)?.groups?.['types'] ?? '';

  return expected.split('", "').join(',');
}

// Takes the text between the quotes that follow a word, which may hold a quote of its own.
function readAfter(message: string, word: string): string {
  return new RegExp(`${word} "(?<text>.*)"\\.$`, 'su').exec(message)?.groups?.['text'] ?? '';
}

function writeDependency(message: string): string {
  const groups = /^Instance has "(?<present>.*)" but does not have "(?<missing>.*)"\.$/su.exec(
    message,
  )?.groups;

  return `must have property ${groups?.['missing'] ?? ''} when property ${groups?.['present'] ?? ''} is present`;
}

// Takes the nth number in a message, counting from 1.
function readNumber(message: string, position: number): string {
  return message.match(/\d+/gu)?.[position - 1] ?? '';
}

function writeOverLimit(
  error: OutputUnit,
  size: number | null,
  unit: 'characters' | 'items',
): string {
  const limit = Number(/>\s*(?<limit>\d+)\)/u.exec(error.error)?.groups?.['limit']);

  if (size !== null && Number.isFinite(limit)) {
    return formatOverLimit(size, limit, unit);
  }

  return `must NOT have more than ${Number.isFinite(limit) ? limit : 'the allowed number of'} ${unit}`;
}

function writeDuplicates(message: string): string {
  const [first, second] = (message.match(/\d+/gu) ?? [])
    .map(Number)
    .toSorted((left, right) => left - right);

  return first === undefined || second === undefined
    ? 'must NOT have duplicate items'
    : `must NOT have duplicate items (items ## ${first} and ${second} are identical)`;
}

function writePattern(schema: Schema | null): string {
  return typeof schema?.pattern === 'string'
    ? `must match pattern "${schema.pattern}"`
    : 'must match its pattern';
}

function readLastNumber(message: string): string {
  return /(?<number>-?[\d.]+(?:e[+-]?\d+)?)\.$/iu.exec(message)?.groups?.['number'] ?? '';
}

function writeContains(schema: Schema | null): string {
  const min = schema?.minContains ?? 1;
  const max = schema?.maxContains;

  return max === undefined
    ? `must contain at least ${min} valid item(s)`
    : `must contain at least ${min} and no more than ${max} valid item(s)`;
}
