import type { SchemaNode } from '@heynixie/agent';
import { isRecord } from '@zgeoff/std';

// The schemas of an anyOf and of a oneOf, in order. A schema with neither has none.
export function listSchemaBranches(schema: SchemaNode): readonly SchemaNode[] {
  return [schema['anyOf'], schema['oneOf']].flatMap((listed) => {
    const branches: readonly unknown[] = Array.isArray(listed) ? listed : [];

    return branches.filter((branch) => isRecord(branch));
  });
}
