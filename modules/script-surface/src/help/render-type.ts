import { isRecord } from '@zgeoff/std';

// A JSON schema as a short TypeScript type, with each field's description beside it.
export function renderType(schema: unknown): string {
  if (!isRecord(schema)) {
    return 'unknown';
  }

  if ('const' in schema) {
    return JSON.stringify(schema['const']);
  }

  if (Array.isArray(schema['enum'])) {
    return schema['enum'].map((value) => JSON.stringify(value)).join(' | ');
  }

  const branches = schema['anyOf'] ?? schema['oneOf'];

  if (Array.isArray(branches)) {
    return branches.map((branch: unknown) => renderBranch(branch)).join(' | ');
  }

  if (schema['type'] === 'array') {
    return `(${renderType(schema['items'])})[]`;
  }

  if (isRecord(schema['properties'])) {
    return renderFields(schema['properties'], schema['required']);
  }

  const type = schema['type'];

  if (Array.isArray(type)) {
    return type.join(' | ');
  }

  return typeof type === 'string' ? type : 'unknown';
}

// A branch can say what choosing it means, such as when a trigger fires.
function renderBranch(branch: unknown): string {
  return `${renderType(branch)}${renderNote(branch)}`;
}

function renderNote(schema: unknown): string {
  return isRecord(schema) && typeof schema['description'] === 'string'
    ? ` /* ${schema['description']} */`
    : '';
}

function renderFields(fields: Readonly<Record<string, unknown>>, required: unknown): string {
  const names: readonly unknown[] = Array.isArray(required) ? required : [];

  const shown = Object.entries(fields).map(
    ([name, field]) =>
      `${name}${names.includes(name) ? '' : '?'}: ${renderType(field)}${renderNote(field)}`,
  );

  return shown.length === 0 ? '{}' : `{ ${shown.join('; ')} }`;
}
