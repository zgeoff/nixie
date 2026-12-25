import { isRecord } from '@zgeoff/std';

// A JSON schema as a short TypeScript type, with each field's description beside it unless the caller
// wants a sketch.
export function renderType(schema: unknown, hasNotes = true): string {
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
    const types = branches.map((branch: unknown) => renderBranch(branch, hasNotes));

    return [...new Set(types)].join(' | ');
  }

  if (schema['type'] === 'array') {
    return `(${renderType(schema['items'], hasNotes)})[]`;
  }

  if (isRecord(schema['properties'])) {
    const fields = renderFields(schema['properties'], schema['required'], hasNotes);
    const types: unknown = schema['type'];

    return Array.isArray(types) && types.includes('null') ? `${fields} | null` : fields;
  }

  const type = schema['type'];

  if (Array.isArray(type)) {
    return type.join(' | ');
  }

  return typeof type === 'string' ? type : 'unknown';
}

// A branch can say what choosing it means, such as when a trigger fires.
function renderBranch(branch: unknown, hasNotes: boolean): string {
  return `${renderType(branch, hasNotes)}${renderNote(branch, hasNotes)}`;
}

function renderNote(schema: unknown, hasNotes: boolean): string {
  return hasNotes && isRecord(schema) && typeof schema['description'] === 'string'
    ? ` /* ${schema['description']} */`
    : '';
}

function renderFields(
  fields: Readonly<Record<string, unknown>>,
  required: unknown,
  hasNotes: boolean,
): string {
  const names: readonly unknown[] = Array.isArray(required) ? required : [];

  const shown = Object.entries(fields).map(
    ([name, field]) =>
      `${name}${names.includes(name) ? '' : '?'}: ${renderType(field, hasNotes)}${renderNote(field, hasNotes)}`,
  );

  return shown.length === 0 ? '{}' : `{ ${shown.join('; ')} }`;
}
