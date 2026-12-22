import { isRecord } from '@zgeoff/std';
import type { V1TaskSource } from '../types';
import { parseJson } from './parse-json';

// The names of the definitions that no armed schedule runs and that are turned off. A definition is
// at the version its change in force names, or else at the newest one that v1 stored.
export function collectDisabledNames(
  source: Pick<V1TaskSource, 'versions' | 'triggers' | 'changes'>,
): string[] {
  const armed = source.triggers.filter((trigger) => trigger.definition_hash !== null);

  const armedIDs = new Set(armed.map((trigger) => trigger.definition_id));
  const newest = new Map(source.versions.map((row) => [row.definition_id, row]));

  const inForce = source.changes.filter((change) => change.state === 'in_force');

  const changed = new Map(inForce.map((change) => [change.definition_id, change.definition_hash]));

  return [...newest.values()].flatMap((last) => {
    const hash = changed.get(last.definition_id) ?? last.definition_hash;
    const row = source.versions.find((version) => version.definition_hash === hash) ?? last;
    const form = armedIDs.has(row.definition_id) ? null : parseJson(row.form);

    return isRecord(form) && form['enabled'] === false && typeof form['name'] === 'string'
      ? [form['name']]
      : [];
  });
}
