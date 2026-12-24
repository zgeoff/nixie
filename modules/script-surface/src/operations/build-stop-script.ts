import { done, field } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { RUN_OPERATION, SCRIPT_SUBJECT_TYPE } from '../constants.ts';
import { writeScriptEnd } from '../outcome/write-script-end.ts';
import { readScript } from '../state/read-script.ts';
import type { ScriptsScope } from '../types.ts';
import { findCallingThread } from './find-calling-thread.ts';
import { isOwnScript } from './is-own-script.ts';
import type { ScriptPorts } from './types.ts';

const stopInput = z.strictObject({
  scriptID: field
    .id(SCRIPT_SUBJECT_TYPE)
    .describe('The ID of the script, as execute gave it, such as scr_3k9a.'),
});

const stopOutput = z.object({ state: z.enum(['returned', 'threw', 'stopped']) });

export function buildStopScript(
  ports: ScriptPorts,
): Operation<ScriptsScope, z.infer<typeof stopInput>, z.infer<typeof stopOutput>> {
  return {
    description:
      'Stops a script that you started with execute. Use it when you no longer need what the script does. What it did stays done, and a question it asked {{ owner.name }} closes. A script that has ended stays as it ended.',
    toolName: 'execute_stop',
    grantedWith: RUN_OPERATION,
    input: stopInput,
    output: stopOutput,
    impact: () => ({ changesData: true, undoable: false, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Stop a script', fields: [] }),
    check: async (input, tx) => {
      const script = await readScript(tx, input.scriptID);

      return script === null || !isOwnScript(script.row, tx.action.cause)
        ? { kind: 'invalid', path: ['scriptID'], message: 'names no script that you started' }
        : undefined;
    },
    apply: async (tx, input) => {
      const script = await readScript(tx, input.scriptID);

      if (script === null) {
        return done({ state: 'stopped' });
      }

      if (script.row.state !== 'open') {
        return done({ state: script.row.state });
      }

      const caller = findCallingThread(tx.action.cause);

      await writeScriptEnd(tx, ports, {
        script,
        end: { state: 'stopped', why: 'it was stopped' },
        ...(caller === null ? {} : { heardBy: caller }),
      });

      return done({ state: 'stopped' });
    },
  };
}
