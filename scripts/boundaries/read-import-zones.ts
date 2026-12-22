import { join } from 'node:path';
import type { ImportZonesOptions } from '@zgeoff/oxlint-config/import-zones';
import { isRecord } from '@zgeoff/std';

// The options that the repo's lint config gives the import-zones rule, as they stand in the file.
export async function readImportZones(root: string): Promise<ImportZonesOptions> {
  const text = await Bun.file(join(root, '.oxlintrc.json')).text();

  const config: unknown = Bun.JSONC.parse(text);
  const rules = isRecord(config) ? config['rules'] : undefined;
  const rule = isRecord(rules) ? rules['zgeoff/import-zones'] : undefined;
  const options: unknown = Array.isArray(rule) ? rule[1] : undefined;

  if (!isImportZonesOptions(options)) {
    throw new Error('.oxlintrc.json gives zgeoff/import-zones no zones and edges');
  }

  return options;
}

// The lint run checks the rest of the options against the rule's own schema.
function isImportZonesOptions(value: unknown): value is ImportZonesOptions {
  return (
    isRecord(value) &&
    isRecord(value['zones']) &&
    Object.values(value['zones']).every((globs) => Array.isArray(globs)) &&
    Array.isArray(value['edges']) &&
    value['edges'].every((edge) => isRecord(edge) && Array.isArray(edge['from']))
  );
}
