import type { ReadTx, SubjectRef } from '@heynixie/kernel';
import { SCRIPT_SUBJECT_TYPE } from '../constants.ts';
import type { StoredScript } from '../state/read-script.ts';
import { subjectList } from '../state/subject-list.ts';
import type { ScriptOutcome, ScriptsScope } from '../types.ts';
import type { ScriptPhase } from '../watch/create-script-watch.ts';
import { collectActions } from './collect-actions.ts';
import { reportedPayload } from './outcome-schema.ts';

// How a script stands now. phase is what this process knows of it, or null when no step of it ran here.
export async function readOutcome(
  tx: ReadTx<ScriptsScope>,
  script: StoredScript,
  phase: ScriptPhase | null,
): Promise<ScriptOutcome> {
  const row = script.row;

  if (row.state !== 'open') {
    const read =
      row.reported_event_id === null ? null : await tx.readPayload(row.reported_event_id);

    return read?.kind === 'present' && Object.keys(read.payload).length > 0
      ? { state: row.state, ...reportedPayload.parse(read.payload) }
      : { state: row.state, why: 'the script result is unavailable', actions: [], pictures: [] };
  }

  const did = { actions: collectActions(script.heard), pictures: [] };

  const cause: readonly SubjectRef[] = [
    { type: SCRIPT_SUBJECT_TYPE, id: row.script_id },
    ...subjectList.parse(JSON.parse(row.cause)),
  ];

  const work = await tx.readCauseState(cause);

  if (work.stopped !== null) {
    return { state: 'stopped', why: 'the work that started it was stopped', ...did };
  }

  if (work.held !== null) {
    const what = work.held.scope === 'all' ? 'nixie is' : 'the work that started it is';

    return { state: 'waits', why: `${what} on hold, and it goes on once that ends`, ...did };
  }

  if (phase?.kind === 'waits') {
    return { state: 'waits', ...(phase.why === null ? {} : { why: phase.why }), ...did };
  }

  if (phase === null) {
    const counts = await tx.readOpenActionCounts(SCRIPT_SUBJECT_TYPE);

    return { state: counts.has(row.script_id) ? 'waits' : 'running', ...did };
  }

  return { state: 'running', ...did };
}
