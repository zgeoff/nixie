import { isRecord } from '@zgeoff/std';

export interface FileField {
  readonly path: readonly (string | number)[];
  readonly fileID: string;
  readonly mediaTypes: readonly string[] | null;
  readonly maxBytes: number | null;
  readonly isShown: boolean;
}

// Each stored file a value names, by walking it beside the JSON Schema that marks its fields.
export function collectFileFields(
  schema: unknown,
  value: unknown,
  path: FileField['path'] = [],
  root: unknown = schema,
): readonly FileField[] {
  if (isRecord(schema) && typeof schema['$ref'] === 'string') {
    return collectFileFields(getTarget(root, schema['$ref']), value, path, root);
  }

  if (!isRecord(schema) || value === undefined || value === null) {
    return [];
  }

  if (schema['meaning'] === 'file') {
    return typeof value === 'string' ? [toFileField(schema, value, path)] : [];
  }

  const branches = [schema['anyOf'], schema['oneOf'], schema['allOf']]
    .filter((listed) => Array.isArray(listed))
    .flat();

  // A value of one branch can match the fields of another, and then names its file twice.
  const inBranches = new Map(
    branches
      .flatMap((branch) => collectFileFields(branch, value, path, root))
      .map((found) => [JSON.stringify(found.path), found]),
  );

  return [...inBranches.values(), ...collectChildren(schema, value, path, root)];
}

// Where a schema that holds itself points: the whole of it, or one of its named parts.
function getTarget(root: unknown, ref: string): unknown {
  const parts = isRecord(root) && isRecord(root['$defs']) ? root['$defs'] : {};

  return ref === '#' ? root : parts[ref.replace('#/$defs/', '')];
}

function toFileField(
  schema: Readonly<Record<string, unknown>>,
  fileID: string,
  path: FileField['path'],
): FileField {
  const mediaTypes = schema['mediaTypes'];
  const maxBytes = schema['maxBytes'];

  return {
    path,
    fileID,
    mediaTypes: Array.isArray(mediaTypes)
      ? mediaTypes.filter((type) => typeof type === 'string')
      : null,
    maxBytes: typeof maxBytes === 'number' ? maxBytes : null,
    isShown: schema['isShown'] === true,
  };
}

function collectChildren(
  schema: Readonly<Record<string, unknown>>,
  value: unknown,
  path: FileField['path'],
  root: unknown,
): readonly FileField[] {
  if (Array.isArray(value)) {
    const places: readonly unknown[] = Array.isArray(schema['prefixItems'])
      ? schema['prefixItems']
      : [];

    return value.flatMap((item: unknown, index) =>
      collectFileFields(places[index] ?? schema['items'], item, [...path, index], root),
    );
  }

  if (!isRecord(value)) {
    return [];
  }

  const properties = isRecord(schema['properties']) ? schema['properties'] : {};

  return Object.entries(value).flatMap(([name, child]) =>
    collectFileFields(
      properties[name] ?? schema['additionalProperties'],
      child,
      [...path, name],
      root,
    ),
  );
}
