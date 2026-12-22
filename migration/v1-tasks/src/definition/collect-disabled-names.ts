import { isRecord } from '@zgeoff/std';
import type { V1TaskTriggerRow, V1VersionRow } from '../types';
import { parseJson } from './parse-json';

// The names of the definitions that no armed schedule runs and whose newest version is turned off.
// The versions come in the order v1 stored them.
export function collectDisabledNames(
  versions: readonly V1VersionRow[],
  armed: readonly V1TaskTriggerRow[],
): string[] {
  const armedIDs = new Set(armed.map((trigger) => trigger.definition_id));
  const newest = new Map(versions.map((row) => [row.definition_id, row]));

  return [...newest.values()].flatMap((row) => {
    const form = armedIDs.has(row.definition_id) ? null : parseJson(row.form);

    return isRecord(form) && form['enabled'] === false && typeof form['name'] === 'string'
      ? [form['name']]
      : [];
  });
}
