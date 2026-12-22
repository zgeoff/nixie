import { LOOP_KINDS } from '../constants.ts';
import { renderTaskState } from '../render/render-task-state.ts';
import type { KeptAction } from '../render/render-task-state.ts';
import type { LoopRecord } from '../state/types.ts';
import type { OpenTurn } from './pick-step.ts';
import type { StepRun } from './types.ts';
import { writeLoopEvent } from './write-loop-event.ts';

// Tells a turn that a restart cut where its own proposals and actions stand now, before its next
// request.
export async function runTaskState(run: StepRun, turn: OpenTurn): Promise<void> {
  const step = run.thread.step;
  const answers = turn.records.flatMap((record) => (record.kind === 'message' ? [record] : []));
  const kept: KeptAction[] = [];

  for (const answer of answers) {
    for (const call of answer.calls) {
      const action = await step.readKept(`${answer.requestID}/${call.id}`, call.name);

      if (action !== null) {
        kept.push({ ...action, questionShortID: findQuestionShortID(turn, answer, call.id) });
      }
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

// The question that the call's first result told the model of. A later answer may use the call's ID
// again, so the end nearest after its own answer counts.
function findQuestionShortID(turn: OpenTurn, answer: LoopRecord, callID: string): string | null {
  const ended = turn.records.find(
    (record) => record.seq > answer.seq && record.kind === 'call-ended' && record.callID === callID,
  );

  return ended?.kind === 'call-ended' ? (ended.questionShortID ?? null) : null;
}
