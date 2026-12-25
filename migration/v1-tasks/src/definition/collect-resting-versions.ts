import { isRecord } from '@zgeoff/std';
import type { V1TaskSource, V1VersionRow } from '../types';
import { collectCurrentVersions } from './collect-current-versions';
import { parseJson } from './parse-json';

// The definitions that no time starts and that a message still could: one whose v1 task waits, or one that
// a change in force lets a message wake. A definition from the folder that has no open task may be deleted
// there, which v1 doesn't say, so it stays out.
export function collectRestingVersions(
  source: Pick<V1TaskSource, 'versions' | 'triggers' | 'changes' | 'tasks' | 'folderTasks'>,
): readonly V1VersionRow[] {
  // v1 keeps the row of a schedule that a definition lost, with no version.
  const armed = source.triggers.filter((trigger) => trigger.definition_hash !== null);

  const scheduledIDs = new Set(armed.map((trigger) => trigger.definition_id));

  const waitingIDs = new Set(
    source.tasks
      .filter((task) => task.state === 'waiting' && task.definition_hash !== null)
      .map((task) => task.definition_id),
  );

  const inForce = source.changes.filter((change) => change.state === 'in_force');

  const removedIDs = new Set(
    inForce
      .filter((change) => change.definition_hash === null)
      .map((change) => change.definition_id),
  );

  const changedIDs = new Set(inForce.map((change) => change.definition_id));

  return collectCurrentVersions(source).filter((row) => {
    const id = row.definition_id;
    const form = parseJson(row.form);

    if (
      scheduledIDs.has(id) ||
      removedIDs.has(id) ||
      !isRecord(form) ||
      form['enabled'] === false
    ) {
      return false;
    }

    return waitingIDs.has(id) || (changedIDs.has(id) && form['wakeable'] === true);
  });
}
