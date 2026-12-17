import type { JsonObject } from '@heynixie/kernel';
import { z } from 'zod';
import { isJsonObject } from '../json/is-json-object.ts';
import type { Reference, VersionRow } from '../types.ts';

export interface VersionLinks {
  readonly references: readonly Reference[];
  readonly clear: JsonObject;
}

const targetSchema = z.object({ type: z.string(), id: z.string() });
const referencesSchema = z.array(z.object({ role: z.string(), target: targetSchema }));

// The references and feature clear fields a version's event carried, as its row keeps them.
export function parseVersionLinks(row: VersionRow): VersionLinks {
  const references = referencesSchema.parse(JSON.parse(row.references_json));
  const clear: unknown = JSON.parse(row.clear_json);

  return { references, clear: isJsonObject(clear) ? clear : {} };
}
