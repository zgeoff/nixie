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

// cfworker looks a format up on its shared table as on any object, so a name like hasOwnProperty
// would run an inherited method. For this one synchronous call, every format the schema names
// accepts any text.
function validateWithoutFormats(
  schema: Record<string, unknown>,
  config: unknown,
): ValidationResult {
  const validator = new Validator(schema, '2020-12', false);

  const original = { ...format };

  for (const name of [...Object.keys(format), ...collectFormatNames(schema)]) {
    format[name] = () => true;
  }

  try {
    return validator.validate(config);
  } finally {
    for (const name of Object.keys(format)) {
      Reflect.deleteProperty(format, name);
    }

    Object.assign(format, original);
  }
}

function collectFormatNames(node: unknown): string[] {
  if (Array.isArray(node)) {
    return node.flatMap((child) => collectFormatNames(child));
  }

  if (!isRecord(node)) {
    return [];
  }

  return Object.entries(node).flatMap(([key, child]) =>
    key === 'format' && typeof child === 'string' ? [child] : collectFormatNames(child),
  );
}

function describeRefusal(keyword: string, message: string): string {
  if (keyword === 'additionalProperties') {
    return 'must NOT have additional properties';
  }

  return keyword === 'type'
    ? `must be ${/Expected "(?<types>.*)"\.$/u.exec(message)?.groups?.['types'] ?? 'valid'}`
    : message;
}
