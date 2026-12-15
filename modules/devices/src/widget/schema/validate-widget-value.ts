import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';

const schema = z.strictObject({
  type: z.enum(['object', 'array', 'string', 'integer', 'number', 'boolean', 'null']).optional(),
  description: z.string().optional(),
  properties: z.record(z.string(), z.unknown()).optional(),
  required: z.array(z.string()).optional(),
  additionalProperties: z.boolean().optional(),
  items: z.unknown().optional(),
  enum: z.array(z.unknown()).min(1).optional(),
});

export function validateWidgetValue(
  rule: unknown,
  value: unknown,
  path: string,
  depth = 0,
): string[] {
  if (rule === undefined) {
    return [];
  }

  const checked = schema.safeParse(rule);

  if (depth > 12 || !checked.success) {
    return [`${path} has an invalid or unsupported schema.`];
  }

  const spec = checked.data;
  const errors: string[] = [];
  const record = z.record(z.string(), z.unknown()).safeParse(value);

  if (value !== undefined) {
    if (spec.type !== undefined && !hasType(spec.type, value)) {
      return [`${path} must be a ${spec.type}.`];
    }

    if (
      spec.enum !== undefined &&
      !spec.enum.some((candidate) => isDeepStrictEqual(candidate, value))
    ) {
      errors.push(`${path} is not an allowed value.`);
    }
  }

  if (record.success) {
    for (const key of spec.required ?? []) {
      if (!Object.hasOwn(record.data, key)) {
        errors.push(`${path}.${key} is required.`);
      }
    }

    if (spec.additionalProperties === false) {
      for (const key of Object.keys(record.data)) {
        if (!Object.hasOwn(spec.properties ?? {}, key)) {
          errors.push(`${path}.${key} is not declared.`);
        }
      }
    }
  }

  for (const [key, nested] of Object.entries(spec.properties ?? {})) {
    const field = record.success && Object.hasOwn(record.data, key) ? record.data[key] : undefined;

    errors.push(...validateWidgetValue(nested, field, `${path}.${key}`, depth + 1));
  }

  if (spec.items !== undefined) {
    if (Array.isArray(value) && value.length > 0) {
      for (const [index, item] of value.entries()) {
        errors.push(...validateWidgetValue(spec.items, item, `${path}[${index}]`, depth + 1));
      }
    } else {
      errors.push(...validateWidgetValue(spec.items, undefined, `${path}[]`, depth + 1));
    }
  }

  return errors;
}

function hasType(type: string, value: unknown): boolean {
  if (type === 'object') {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  }

  if (type === 'integer') {
    return Number.isInteger(value);
  }

  if (type === 'array') {
    return Array.isArray(value);
  }

  if (type === 'null') {
    return value === null;
  }

  return typeof value === type;
}
