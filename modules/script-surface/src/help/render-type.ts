import { isRecord } from '@zgeoff/std';

// whole puts each field's description beside it, and sketch leaves them out.
type TypeDetail = 'whole' | 'sketch';

// A JSON schema as a short TypeScript type.
export function renderType(schema: unknown, detail: TypeDetail = 'whole'): string {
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
    return branches.map((branch: unknown) => renderBranch(branch, detail)).join(' | ');
  }

  if (schema['type'] === 'array') {
    return `(${renderType(schema['items'], detail)})[]`;
  }

  if (isRecord(schema['properties'])) {
    return renderFields(schema['properties'], schema['required'], detail);
  }

  const type = schema['type'];

  if (Array.isArray(type)) {
    return type.join(' | ');
  }

  return typeof type === 'string' ? type : 'unknown';
}

// A branch can say what choosing it means, such as when a trigger fires.
function renderBranch(branch: unknown, detail: TypeDetail): string {
  return `${renderType(branch, detail)}${renderNote(branch, detail)}`;
}

function renderNote(schema: unknown, detail: TypeDetail): string {
  return detail === 'whole' && isRecord(schema) && typeof schema['description'] === 'string'
    ? ` /* ${schema['description']} */`
    : '';
}

function renderFields(
  fields: Readonly<Record<string, unknown>>,
  required: unknown,
  detail: TypeDetail,
): string {
  const names: readonly unknown[] = Array.isArray(required) ? required : [];

  const shown = Object.entries(fields).map(
    ([name, field]) =>
      `${name}${names.includes(name) ? '' : '?'}: ${renderType(field, detail)}${renderNote(field, detail)}`,
  );

  return shown.length === 0 ? '{}' : `{ ${shown.join('; ')} }`;
}
