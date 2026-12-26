import plugin from '@zgeoff/oxlint-config/plugin';
import { isRecord } from '@zgeoff/std';
import type { LintRule } from '../types.ts';

// The import-zones rule that lint loads, from the installed shared config.
export function readImportZonesRule(): LintRule {
  const rules = isRecord(plugin) ? plugin['rules'] : undefined;
  const rule = isRecord(rules) ? rules['import-zones'] : undefined;

  if (!isLintRule(rule)) {
    throw new Error('@zgeoff/oxlint-config/plugin holds no import-zones rule');
  }

  return rule;
}

function isLintRule(value: unknown): value is LintRule {
  return isRecord(value) && typeof value['create'] === 'function';
}
