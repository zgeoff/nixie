import { isRecord } from '@zgeoff/std';

interface JSONSchemaParams {
  readonly io: 'input';
}

interface InputSchema {
  readonly toJSONSchema: (params: JSONSchemaParams) => unknown;
}

export interface InstalledFeature {
  readonly operations: Readonly<Record<string, { readonly input: InputSchema }>>;
}

// Every installed operation with each argument path its input takes, such as image.eventID, read
// from the same input schema the assistant's tool listing shows.
export function collectOperationArguments(
  features: readonly InstalledFeature[],
): ReadonlyMap<string, ReadonlySet<string>> {
  return new Map(
    features.flatMap((feature) =>
      Object.entries(feature.operations).map(([name, operation]) => [
        name,
        new Set(collectSchemaPaths(operation.input.toJSONSchema({ io: 'input' }), '')),
      ]),
    ),
  );
}

// A rule reads an argument by its dotted path through objects, and never into a list.
function collectSchemaPaths(schema: unknown, prefix: string): string[] {
  if (!isRecord(schema)) {
    return [];
  }

  const properties = isRecord(schema['properties']) ? Object.entries(schema['properties']) : [];

  const variants = ['anyOf', 'oneOf', 'allOf'].flatMap((key): unknown[] => {
    const listed = schema[key];

    return Array.isArray(listed) ? listed : [];
  });

  const paths: string[] = [];

  for (const [name, property] of properties) {
    const path = prefix === '' ? name : `${prefix}.${name}`;

    paths.push(path, ...collectSchemaPaths(property, path));
  }

  for (const variant of variants) {
    paths.push(...collectSchemaPaths(variant, prefix));
  }

  return paths;
}
