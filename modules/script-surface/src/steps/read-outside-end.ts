import type { ReadTx } from '@heynixie/kernel';
import { SCRIPT_SUBJECT_TYPE } from '../constants.ts';
import type { Ending } from '../outcome/write-script-end.ts';
import type { StoredScript } from '../state/read-script.ts';
import { subjectList } from '../state/subject-list.ts';
import type { ScriptsScope } from '../types.ts';
import { pickGone } from './pick-gone.ts';
import { readRestoredEnd } from './read-restored-end.ts';

// Why a script ends though none of its steps ended it, or null while it may go on.
export async function readOutsideEnd(
  tx: ReadTx<ScriptsScope>,
  script: StoredScript,
): Promise<Pick<Ending, 'end' | 'heardBy'> | null> {
  const work = await tx.readCauseState([
    { type: SCRIPT_SUBJECT_TYPE, id: script.row.script_id },
    ...subjectList.parse(JSON.parse(script.row.cause)),
  ]);

  if (work.stopped !== null) {
    return {
      end: { state: 'stopped', why: 'the work that started it was stopped' },

      // Whoever stopped the work knows, and a message would start it again.
      heardBy: script.row.starter_id,
    };
  }

  const restored = await readRestoredEnd(tx, script.row.started_at_ms);

  const end = pickGone(script) ?? restored;

  return end === null ? null : { end };
}
