import { LOOP_KINDS } from '../constants.ts';
import { renderTaskState } from '../render/render-task-state.ts';
import type { KeptAction } from '../render/render-task-state.ts';
import type { OpenTurn } from './pick-step.ts';
import type { StepRun, ThreadStep } from './types.ts';
import { writeLoopEvent } from './write-loop-event.ts';

// Tells a turn that a restart cut where its own proposals and actions stand now, before its next
// request.
export async function runTaskState(run: StepRun, step: ThreadStep, turn: OpenTurn): Promise<void> {
  const answers = turn.records.flatMap((record) => (record.kind === 'message' ? [record] : []));
  const kept: KeptAction[] = [];

  for (const answer of answers) {
    for (const call of answer.calls) {
      const action = await step.readKept(`${answer.requestID}/${call.id}`, call.name);

      kept.push(...(action === null ? [] : [action]));
    }
  }

  const text = renderTaskState(kept, run.runtime.ownerName);

  if (text !== null) {
    await writeLoopEvent(run, LOOP_KINDS.taskState, {
      clear: { turnID: turn.turnID },
      payload: { text },
    });
  }
}
