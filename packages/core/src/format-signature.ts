import { isRecord } from '@zgeoff/std';
import { z } from 'zod';
import type { Operation } from './types.ts';

// Renders an operation as a TypeScript-like signature, from the same schemas the host checks.
export function formatSignature(name: string, operation: Operation): string {
  const input = formatSchema(
    z.toJSONSchema(operation.input, { io: 'input', unrepresentable: 'any' }),
  );

  const output = formatSchema(
    z.toJSONSchema(operation.output, { io: 'output', unrepresentable: 'any' }),
  );

  return `${name}(input: ${input}): Promise<${output}>`;
}

function formatSchema(schema: unknown): string {
  if (!isRecord(schema)) {
    return 'unknown';
  }

  if (Array.isArray(schema['enum'])) {
    return schema['enum'].map((value) => JSON.stringify(value)).join(' | ');
  }

  if ('const' in schema) {
    return JSON.stringify(schema['const']);
  }

  const union = schema['anyOf'] ?? schema['oneOf'];

  if (Array.isArray(union)) {
    return union.map((member) => formatSchema(member)).join(' | ');
  }

  const type = schema['type'];

  if (type === 'array') {
    return `${formatSchema(schema['items'])}[]`;
  }

  if (type === 'object') {
    return formatObject(schema);
  }

  if (type === 'integer') {
    return 'number';
  }

  if (typeof type === 'string') {
    return type;
  }

  return 'unknown';
}

function formatObject(schema: Record<string, unknown>): string {
  const properties = schema['properties'];

  if (!isRecord(properties)) {
    return 'object';
  }

  const required = Array.isArray(schema['required']) ? schema['required'] : [];

  const fields = Object.entries(properties).map(([key, value]) => {
    const mark = required.includes(key) ? '' : '?';

    return `${key}${mark}: ${formatSchema(value)}`;
  });

  return `{ ${fields.join('; ')} }`;
}
