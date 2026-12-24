import { done, field } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { RUN_OPERATION, SCRIPT_SUBJECT_TYPE } from '../constants.ts';
import { outcomeSchema } from '../outcome/outcome-schema.ts';
import { readOutcome } from '../outcome/read-outcome.ts';
import { readScript } from '../state/read-script.ts';
import type { ScriptsScope } from '../types.ts';
import { isOwnScript } from './is-own-script.ts';
import type { ScriptPorts } from './types.ts';

const resultInput = z.strictObject({
  scriptID: field
    .id(SCRIPT_SUBJECT_TYPE)
    .describe('The ID of the script, as execute gave it, such as scr_3k9a.'),
});

const resultOutput = z.object({ ...outcomeSchema.shape, isPrivate: z.boolean() });

type ResultInput = z.infer<typeof resultInput>;

type ResultOutput = z.infer<typeof resultOutput>;

export function buildReadResult(
  ports: ScriptPorts,
): Operation<ScriptsScope, ResultInput, ResultOutput> {
  return {
    description:
      'Reads how a script that you started with execute stands: whether it still runs or waits, what it returned, and what it did. Use it only to look sooner, because a message comes by itself when the script ends. To end a script early, use execute_stop.',
    toolName: 'execute_result',
    grantedWith: RUN_OPERATION,
    input: resultInput,
    output: resultOutput,
    isPrivate: (_input, output) => output.isPrivate,
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Read the result of a script', fields: [] }),
    check: async (input, tx) => {
      const script = await readScript(tx, input.scriptID);

      return script === null || !isOwnScript(script.row, tx.action.cause)
        ? { kind: 'invalid', path: ['scriptID'], message: 'names no script that you started' }
        : undefined;
    },
    apply: async (tx, input) => {
      const script = await readScript(tx, input.scriptID);

      if (script === null) {
        return done({ state: 'stopped' as const, actions: [], pictures: [], isPrivate: false });
      }

      const outcome = await readOutcome(tx, script, ports.watch.getPhase(input.scriptID));

      return done({
        ...outcome,
        actions: [...outcome.actions],
        pictures: [...outcome.pictures],
        isPrivate: script.heard.some((call) => call.isPrivate),
      });
    },
  };
}
