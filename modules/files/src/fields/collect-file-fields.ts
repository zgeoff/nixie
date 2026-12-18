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
): readonly FileField[] {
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
      .flatMap((branch) => collectFileFields(branch, value, path))
      .map((found) => [JSON.stringify(found.path), found]),
  );

  return [...inBranches.values(), ...collectChildren(schema, value, path)];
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
): readonly FileField[] {
  if (Array.isArray(value)) {
    return value.flatMap((item: unknown, index) =>
      collectFileFields(schema['items'], item, [...path, index]),
    );
  }

  if (!isRecord(value)) {
    return [];
  }

  const properties = isRecord(schema['properties']) ? schema['properties'] : {};

  return Object.entries(value).flatMap(([name, child]) =>
    collectFileFields(properties[name] ?? schema['additionalProperties'], child, [...path, name]),
  );
}
