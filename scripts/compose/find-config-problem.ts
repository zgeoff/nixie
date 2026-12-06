import { Validator, format } from '@cfworker/json-schema';
import type { ValidationResult } from '@cfworker/json-schema';

// A shipped config.yaml reaches a deployment that runs the release its recipe pins, so that
// release's own schema has to accept it. Returns the first refusal, or null when the schema
// accepts the config, with its formats left unchecked.
export function findConfigProblem(schema: unknown, config: unknown): string | null {
  if (!isRecord(schema)) {
    return 'the schema is not an object';
  }

  const result = validateWithoutFormats(schema, config);

  if (result.valid) {
    return null;
  }

  const first = result.errors.find(
    (error) => error.keyword !== 'properties' && error.keyword !== '$ref',
  );

  if (first === undefined) {
    return 'the schema refuses the config';
  }

  const location = first.instanceLocation.replace(/^#/u, '');

  return `${location === '' ? 'the config' : location} ${describeRefusal(first.keyword, first.error)}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// With no prototype, cfworker's shared table finds no inherited method for a format named like
// hasOwnProperty, and skips it. For this one synchronous call, each format it holds accepts any
// text.
function validateWithoutFormats(
  schema: Record<string, unknown>,
  config: unknown,
): ValidationResult {
  Object.setPrototypeOf(format, null);

  const validator = new Validator(schema, '2020-12', false);
  const original = new Map(Object.entries(format));

  for (const name of original.keys()) {
    format[name] = isAnyText;
  }

  try {
    return validator.validate(config);
  } finally {
    for (const [name, check] of original) {
      format[name] = check;
    }
  }
}

function isAnyText(): boolean {
  return true;
}

function describeRefusal(keyword: string, message: string): string {
  if (keyword === 'additionalProperties') {
    return 'must NOT have additional properties';
  }

  return keyword === 'type'
    ? `must be ${/Expected "(?<types>.*)"\.$/u.exec(message)?.groups?.['types'] ?? 'valid'}`
    : message;
}
