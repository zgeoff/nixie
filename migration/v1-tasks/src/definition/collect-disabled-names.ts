import { isRecord } from '@zgeoff/std';
import type { V1TaskSource } from '../types';
import { collectCurrentVersions } from './collect-current-versions';
import { parseJson } from './parse-json';

// The names of the definitions that no armed schedule runs and that are turned off.
export function collectDisabledNames(
  source: Pick<V1TaskSource, 'versions' | 'triggers' | 'changes'>,
): string[] {
  const armed = source.triggers.filter((trigger) => trigger.definition_hash !== null);

  const armedIDs = new Set(armed.map((trigger) => trigger.definition_id));

  return collectCurrentVersions(source).flatMap((row) => {
    const form = armedIDs.has(row.definition_id) ? null : parseJson(row.form);

    return isRecord(form) && form['enabled'] === false && typeof form['name'] === 'string'
      ? [form['name']]
      : [];
  });
}
