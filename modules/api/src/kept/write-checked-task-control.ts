import { withWriteTransaction } from '@heynixie/log/records';
import { waitAtFaultPoint } from '@heynixie/tasks/runner';
import { withRunEndSettled } from '@heynixie/tasks/runs';
import type {
  AuthorityMovedRefusal,
  TaskControl,
  TaskControlRefusal,
  TaskState,
} from '@heynixie/tasks/task';
import {
  runControlEnded,
  taskStateSchema,
  writeTaskControlInTransaction,
  writeTaskResumeInTransaction,
} from '@heynixie/tasks/task';
import { z } from 'zod';
import type { APIContext, Identity } from '../types';
import { buildInputHash } from '../utils/build-input-hash';
import { probeLiveIdentity } from '../utils/probe-live-identity';
import type { ClientAction } from '../utils/read-client-action';
import { readClientAction } from '../utils/read-client-action';
import { writeClientAction } from '../utils/write-client-action';

interface CheckedTaskControlInput {
  readonly clientActionID: string;
  readonly taskID: string;
  readonly control: TaskControl;
}

export type CheckedTaskControlResult =
  | {
      readonly status: 'controlled';
      readonly taskID: string;
      readonly state: TaskState;
      readonly isPauseRequested: boolean;
      readonly controlledAt: number;
    }
  | {
      readonly status: 'refused';
      readonly refusal: TaskControlRefusal | AuthorityMovedRefusal;
    }
  | { readonly status: 'reused' }
  | { readonly status: 'unauthorized' };

export async function writeCheckedTaskControl(
  context: APIContext,
  caller: Identity,
  input: CheckedTaskControlInput,
): Promise<CheckedTaskControlResult> {
  const procedure = `tasks.${input.control}`;

  const result = await withRunEndSettled(context, () =>
    withWriteTransaction<CheckedTaskControlResult>(context.log.writer, async (tx) => {
      const [live, earlier] = await Promise.all([
        probeLiveIdentity(tx, context, caller.identityID),
        readClientAction(tx, input.clientActionID),
      ]);

      const inputHash = buildInputHash({ taskID: input.taskID });

      const settled = pickSettledControl({
        live,
        earlier,
        procedure,
        inputHash,
        callerID: caller.identityID,
      });

      if (settled !== null) {
        return settled;
      }

      const outcome =
        input.control === 'resume'
          ? await writeTaskResumeInTransaction(tx, context, {
              taskID: input.taskID,
              by: caller.identityID,
            })
          : await writeTaskControlInTransaction(tx, context, {
              taskID: input.taskID,
              control: input.control,
            });

      if (outcome.status === 'refused') {
        return outcome;
      }

      const controlledAt = context.clock.now();

      const controlled = {
        taskID: input.taskID,
        state: outcome.state,
        isPauseRequested: outcome.isPauseRequested,
        controlledAt,
      };

      await writeClientAction(tx, {
        clientActionID: input.clientActionID,
        procedure,
        identityID: caller.identityID,
        inputHash,
        result: controlled,
        recordedAt: controlledAt,
      });

      if (NIXIE_TEST_BUILD) {
        await waitAtFaultPoint('control.commit.before', { kind: 'task', id: input.taskID });
      }

      return { status: 'controlled', ...controlled };
    }),
  );

  if (result.status === 'controlled') {
    await runControlEnded(context, { taskID: input.taskID, control: input.control });
  }

  return result;
}

interface ControlState {
  readonly live: boolean;
  readonly earlier: ClientAction | null;
  readonly procedure: string;
  readonly inputHash: string;
  readonly callerID: string;
}

const controlledResultSchema = z.object({
  taskID: z.string(),
  state: taskStateSchema,
  isPauseRequested: z.boolean(),
  controlledAt: z.number(),
});

function pickSettledControl(state: ControlState): CheckedTaskControlResult | null {
  if (!state.live) {
    return { status: 'unauthorized' };
  }

  if (state.earlier === null) {
    return null;
  }

  const isSameAction =
    state.earlier.procedure === state.procedure &&
    state.earlier.identityID === state.callerID &&
    state.earlier.inputHash === state.inputHash;

  return isSameAction
    ? { status: 'controlled', ...controlledResultSchema.parse(state.earlier.result) }
    : { status: 'reused' };
}
