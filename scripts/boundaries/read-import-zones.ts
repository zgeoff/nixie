import { join } from 'node:path';
import { isRecord } from '@zgeoff/std';
import type { ImportZones, ImportZonesEdge } from './types.ts';

// The options that the repo's lint config gives the import-zones rule. The value holds every option
// as it stands in the file, and the type names only the ones checked here.
export async function readImportZones(root: string): Promise<ImportZones> {
  const text = await Bun.file(join(root, '.oxlintrc.json')).text();

  const config: unknown = Bun.JSONC.parse(text);
  const rules = isRecord(config) ? config['rules'] : undefined;
  const rule = isRecord(rules) ? rules['zgeoff/import-zones'] : undefined;
  const severity: unknown = Array.isArray(rule) ? rule[0] : undefined;
  const options: unknown = Array.isArray(rule) ? rule[1] : undefined;

  if (severity !== 'error' || !isImportZones(options)) {
    throw new Error(
      '.oxlintrc.json must set zgeoff/import-zones to error, with zones and edges that hold lists of strings',
    );
  }

  return options;
}

function isImportZones(value: unknown): value is ImportZones {
  return (
    isRecord(value) &&
    isRecord(value['zones']) &&
    Object.values(value['zones']).every((globs) => isStringList(globs)) &&
    Array.isArray(value['edges']) &&
    value['edges'].every((edge) => isImportZonesEdge(edge))
  );
}

function isStringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function isImportZonesEdge(value: unknown): value is ImportZonesEdge {
  return (
    isRecord(value) &&
    typeof value['name'] === 'string' &&
    isStringList(value['from']) &&
    (value['allow'] === undefined || isStringList(value['allow']))
  );
}
