import { z } from 'zod';

// Pass it as z.toJSONSchema()'s metadata to keep only what a field marks. Zod throws when two parts
// of one schema share an ID, though such a schema parses, so no ID gets through.
export const fieldMarks = Object.assign(z.registry<z.core.JSONSchemaMeta>(), { get: findMark });

function findMark(schema: z.core.$ZodType): z.core.JSONSchemaMeta | undefined {
  const known = z.globalRegistry.get(schema);

  if (known?.['field'] === undefined) {
    return undefined;
  }

  const { id: _id, ...mark } = known;

  return mark;
}
