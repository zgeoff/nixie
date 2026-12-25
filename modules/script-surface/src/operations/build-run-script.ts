import { done, field } from '@heynixie/kernel';
import type { InvalidInput, Operation, SubjectRef } from '@heynixie/kernel';
import { findAskingThread } from '@heynixie/threads';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import {
  CODE_LIMIT_CHARACTERS,
  EXECUTE_TOOL,
  SCRIPT_KINDS,
  SCRIPT_SUBJECT_TYPE,
} from '../constants.ts';
import type { ScriptsScope } from '../types.ts';
import { buildExecuteDescription } from './build-execute-description.ts';
import type { ScriptPorts } from './types.ts';

const runInput = z.strictObject({
  code: z
    .string()
    .min(1)
    .max(CODE_LIMIT_CHARACTERS)
    .describe('The script, as the body of an async function. Its return value comes back to you.'),
});

const runOutput = z.object({ scriptID: field.id(SCRIPT_SUBJECT_TYPE) });

type RunInput = z.infer<typeof runInput>;

// Stores a script and starts its thread, which steps once this has committed.
export function buildRunScript(
  ports: ScriptPorts,
): Operation<ScriptsScope, RunInput, z.infer<typeof runOutput>> {
  return {
    description: buildExecuteDescription({ abilities: [], canFindNotes: false }),
    toolName: EXECUTE_TOOL,
    input: runInput,
    content: ['code'],
    output: runOutput,
    startsWork: true,
    check: (_input, tx) => findStartIssue(tx.action.cause, ports.canRun),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: (input) => ({
      sentence: 'Run a script',
      fields: [{ label: 'Script', value: input.code }],
    }),
    apply: async (tx, input) => {
      const starterID = findAskingThread(tx.action.cause);

      invariant(starterID !== null, 'the check lets only a thread start a script');

      const script = tx.newSubject(SCRIPT_SUBJECT_TYPE);
      const cause = tx.action.cause.map((subject) => ({ type: subject.type, id: subject.id }));

      await tx.append({
        kind: SCRIPT_KINDS.started,
        subject: script,
        references: [{ role: 'copies', target: { type: 'kernel.action', id: tx.action.id } }],
        clear: { actionID: tx.action.id, starterID, startedAtMs: tx.nowMs, cause },
        payload: { code: input.code },
      });

      await ports.work.open(tx.wired, { id: script.id, cause, startedBy: starterID });
      await ports.work.begin(tx.wired, script.id, { run: script });

      await ports.messages.deliver(tx.wired, script.id, 'start', {
        key: 'start',
        value: {},
        copies: [],
        wake: true,
      });

      return done({ scriptID: script.id });
    },
  };
}

function findStartIssue(cause: readonly SubjectRef[], canRun: boolean): InvalidInput | undefined {
  if (!canRun) {
    return { kind: 'invalid', path: ['code'], message: 'nixie has nowhere to run a script' };
  }

  return findAskingThread(cause) === null
    ? {
        kind: 'invalid',
        path: ['code'],
        message: 'only a thread, such as the conversation, runs a script',
      }
    : undefined;
}
