import type { OutputUnit } from '@cfworker/json-schema';
import { formatOverLimit } from './format-over-limit';

type RuleWriter = (error: OutputUnit, size: number | null) => string;

// The text of each rule keeps Ajv's wording, which the model has read. Nothing in it repeats a key
// or a value that the call sent.
const ruleWriters: ReadonlyMap<string, RuleWriter> = new Map<string, RuleWriter>([
  ['type', (error) => `must be ${readExpectedTypes(error.error)}`],
  ['enum', () => 'must be equal to one of the allowed values'],
  ['const', () => 'must be equal to constant'],
  ['required', (error) => `must have required property '${readQuoted(error.error)}'`],
  ['additionalProperties', () => 'must NOT have additional properties'],
  ['unevaluatedProperties', () => 'must NOT have unevaluated properties'],
  ['false', () => 'boolean schema is false'],
  ['propertyNames', () => 'has a key name that is invalid'],
  ['minItems', (error) => `must NOT have fewer than ${readNumber(error.error, 2)} items`],
  ['maxItems', (error, size) => writeOverLimit(error, size, 'items')],
  ['minLength', (error) => `must NOT have fewer than ${readNumber(error.error, 2)} characters`],
  ['maxLength', (error, size) => writeOverLimit(error, size, 'characters')],
  ['minProperties', (error) => `must NOT have fewer than ${readNumber(error.error, 1)} properties`],
  ['maxProperties', (error) => `must NOT have more than ${readNumber(error.error, 1)} properties`],
  ['uniqueItems', () => 'must NOT have duplicate items'],
  ['pattern', () => 'must match its pattern'],
  ['format', (error) => `must match format "${readQuoted(error.error)}"`],
  ['minimum', (error) => `must be >= ${readLastNumber(error.error)}`],
  ['maximum', (error) => `must be <= ${readLastNumber(error.error)}`],
  ['exclusiveMinimum', (error) => `must be > ${readLastNumber(error.error)}`],
  ['exclusiveMaximum', (error) => `must be < ${readLastNumber(error.error)}`],
  ['multipleOf', (error) => `must be multiple of ${readLastNumber(error.error)}`],
  ['anyOf', () => 'must match a schema in anyOf'],
  ['oneOf', () => 'must match exactly one schema in oneOf'],
  ['not', () => 'must NOT be valid'],
  ['contains', () => 'must contain at least 1 valid item(s)'],
  ['if', (error) => `must match "${error.error.includes('"else"') ? 'else' : 'then'}" schema`],
]);

export function buildRuleText(error: OutputUnit, size: number | null): string {
  const writer = ruleWriters.get(error.keyword);

  return writer === undefined ? 'is invalid' : writer(error, size);
}

function readExpectedTypes(message: string): string {
  const expected = /Expected "(?<types>.*)"\.$/su.exec(message)?.groups?.['types'] ?? '';

  return expected.split('", "').join(',');
}

function readQuoted(message: string): string {
  return /"(?<text>[^"]*)"/u.exec(message)?.groups?.['text'] ?? '';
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

function readLastNumber(message: string): string {
  return /(?<number>-?[\d.]+(?:e[+-]?\d+)?)\.$/iu.exec(message)?.groups?.['number'] ?? '';
}
