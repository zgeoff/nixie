import type { DefinitionsContext, TaskRulesUndo } from '@heynixie/definitions';
import { writeTaskRulesUndo } from '@heynixie/definitions';
import { withWriteTransaction } from '@heynixie/log/records';
import { z } from 'zod';
import type { APIContext, Identity } from '../types';
import { buildInputHash } from '../utils/build-input-hash';
import { probeLiveIdentity } from '../utils/probe-live-identity';
import { readClientAction } from '../utils/read-client-action';
import { writeClientAction } from '../utils/write-client-action';

export interface TaskRulesUndoRequest {
  readonly clientActionID: string;
  readonly proposalID: string;
}

interface UndoneRules {
  readonly undone: readonly string[];
  readonly left: readonly { readonly ruleID: string; readonly reason: 'edited' }[];
}

export type TaskRulesUndoRun =
  | ({ readonly status: 'done' } & UndoneRules)
  | { readonly status: 'unauthorized' }
  | { readonly status: 'reused' }
  | { readonly status: 'not_found' };

const procedure = 'rules.undoTaskRules';
const leftSchema = z.object({ ruleID: z.string(), reason: z.literal('edited') });
const storedSchema = z.object({ undone: z.array(z.string()), left: z.array(leftSchema) });

// Undoes one approval of a job's rules as a checked client action: a retry with the same action ID
// returns the first answer, and writes nothing again.
export async function runTaskRulesUndo(
  context: APIContext,
  definitions: DefinitionsContext,
  caller: Identity,
  request: TaskRulesUndoRequest,
): Promise<TaskRulesUndoRun> {
  const inputHash = buildInputHash({ proposalID: request.proposalID });

  const run = await withWriteTransaction(
    context.log.writer,
    async (tx): Promise<{ run: TaskRulesUndoRun; undo: TaskRulesUndo | null }> => {
      if (!(await probeLiveIdentity(tx, context, caller.identityID))) {
        return { run: { status: 'unauthorized' }, undo: null };
      }

      const earlier = await readClientAction(tx, request.clientActionID);

      if (earlier !== null) {
        const isSame =
          earlier.procedure === procedure &&
          earlier.identityID === caller.identityID &&
          earlier.inputHash === inputHash;

        const stored: TaskRulesUndoRun = isSame
          ? { status: 'done', ...storedSchema.parse(earlier.result) }
          : { status: 'reused' };

        return { run: stored, undo: null };
      }

      const undo = await writeTaskRulesUndo(tx, definitions.inForceSeed, request.proposalID);

      if (undo.status === 'not_found') {
        return { run: { status: 'not_found' }, undo };
      }

      await writeClientAction(tx, {
        clientActionID: request.clientActionID,
        procedure,
        identityID: caller.identityID,
        inputHash,
        result: { undone: [...undo.undone], left: undo.left.map((entry) => ({ ...entry })) },
        recordedAt: context.clock.now(),
      });

      return { run: { status: 'done', undone: undo.undone, left: undo.left }, undo };
    },
  );

  if (run.undo?.status === 'undone' && run.undo.seed !== null) {
    definitions.onSeeded(run.undo.seed);
  }

  return run.run;
}
