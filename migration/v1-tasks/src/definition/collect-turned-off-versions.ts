import { isRecord } from '@zgeoff/std';
import type { V1TaskSource, V1VersionRow } from '../types';
import { collectCurrentVersions } from './collect-current-versions';
import { parseJson } from './parse-json';

// The definitions that are turned off and still there: no armed schedule runs one, no change removed it,
// and the folder holds it unless a change put it in force. A one-time one that already ran is done, and
// one that a time starts in the conversation is a reminder.
export function collectTurnedOffVersions(
  source: Pick<
    V1TaskSource,
    'versions' | 'triggers' | 'changes' | 'folderTasks' | 'keyDefinitionIDs'
  >,
): readonly V1VersionRow[] {
  const armed = source.triggers.filter((trigger) => trigger.definition_hash !== null);

  const armedIDs = new Set(armed.map((trigger) => trigger.definition_id));

  const inForce = new Map(
    source.changes
      .filter((change) => change.state === 'in_force')
      .map((change) => [change.definition_id, change.definition_hash]),
  );

  const firedIDs = new Set(source.keyDefinitionIDs);

  return collectCurrentVersions(source).filter((row) => {
    const id = row.definition_id;
    const form = parseJson(row.form);

    if (!isRecord(form) || form['enabled'] !== false || form['target'] === 'conversation') {
      return false;
    }

    const isThere = inForce.has(id)
      ? inForce.get(id) !== null
      : (source.folderTasks?.some((task) => task.definition_id === id) ?? true);

    const trigger = form['trigger'];
    const isSpent = isRecord(trigger) && typeof trigger['at'] === 'string' && firedIDs.has(id);

    return isThere && !armedIDs.has(id) && !isSpent;
  });
}
