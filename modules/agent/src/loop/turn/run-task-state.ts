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
    for (const ref of answer.toolUses) {
      const action = await step.readKept(`${answer.requestID}/${ref.id}`, ref.name);

      if (action !== null) {
        kept.push({ ...action, questionShortID: findQuestionShortID(turn, answer, ref.id) });
      }
    }
  }

  const text = renderTaskState(kept, run.runtime.ownerName);

  if (text !== null) {
    await writeLoopEvent(run, LOOP_KINDS.taskState, {
      clear: { turnID: turn.turnID, zone: run.runtime.timeZone },
      copies: [],
      payload: { text },
    });
  }
}

// The question that the tool use's first result told the model of. A later answer may give its tool
// use the same ID, so the end nearest after its own answer counts.
function findQuestionShortID(turn: OpenTurn, answer: LoopRecord, toolUseID: string): string | null {
  const ended = turn.records.find(
    (record) =>
      record.seq > answer.seq && record.kind === 'tool-use-ended' && record.toolUseID === toolUseID,
  );

  return ended?.kind === 'tool-use-ended' ? (ended.questionShortID ?? null) : null;
}
