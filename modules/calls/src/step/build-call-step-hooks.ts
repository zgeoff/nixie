import { probeOpenProposalSince } from '@heynixie/proposals';
import type { CallStepHooks } from '@heynixie/sessions/runner';
import { readCallTask } from '@heynixie/tasks/runner';
import type { TasksTables } from '@heynixie/tasks/task';
import { conversationTaskID } from '@heynixie/tasks/task';
import { closeCutHandOffs } from '../hand-off/close-cut-hand-offs';
import { sendTurnAnswer } from '../hand-off/send-turn-answer';
import { endAskedCall } from '../hang-up/end-asked-call';
import { hangUpToolName } from '../tool/build-hang-up-tool';
import { ringToolName } from '../tool/build-ring-tool';
import type { CallsContext } from '../types';
import { readCall } from '../utils/read-call';
import { startReconnectWait } from '../utils/start-reconnect-wait';
import { callTurnPrompt } from '../voice/call-turn-prompt';
import { readCallOutcomes } from './read-call-outcomes';
import { runCallStep } from './run-call-turn';
import { runSpeechStep } from './run-speech-step';

// The calls module's side of a call's turns, which the session runner calls around each model turn
// of a call's thread.
export function buildCallStepHooks(
  calls: CallsContext,
  conversationToolNames: readonly string[],
): CallStepHooks {
  return {
    clearSpeech: async () => {
      if (!calls.speech?.attach) {
        return;
      }

      calls.runtime.generation++;

      for (const [callID, sessionID] of calls.sessions) {
        calls.runtime.rounds.delete(callID);
        calls.runtime.skillsSeen.delete(sessionID);
        calls.runtime.watches.get(callID)?.abort();
        calls.sessions.delete(callID);

        startReconnectWait(calls, callID, 'dropped');

        await calls.speech.close(sessionID);
      }
    },
    prompt: calls.speech?.attach
      ? 'Write an attributed closing report for the text conversation. Summarize only the supplied call, without taking further actions.'
      : callTurnPrompt,
    conversationToolNames: calls.speech?.attach ? [] : conversationToolNames,
    addedToolNames: calls.speech?.attach ? [] : [hangUpToolName],

    // a call never rings, so a call cannot ring again and again
    excludedToolNames: [ringToolName],
    runStep: async (step) => {
      const taskID = step.input.taskID;
      const closing = step.input.inbox.some((record) => record.kind === 'call.closing');

      if (calls.speech?.attach) {
        const task = await readCallTask(step.context, taskID);

        const call = task ? await readCall(calls.log.writer.db, task.callID) : null;

        if (!closing) {
          const result = await runSpeechStep(calls, step);

          if (call?.state !== 'ended') {
            return result;
          }

          const prior = await calls.log.writer.db
            .$extendTables<TasksTables>()
            .selectFrom('task_messages')
            .select('message_id')
            .where('from_task', '=', taskID)
            .where('kind', '=', 'report')
            .executeTakeFirst();

          if (!prior) {
            return result;
          }

          const pending = await probeOpenProposalSince(calls.log.writer.db, {
            taskID,
            afterSequence: 0,
          });

          const actions = await step.actions?.probePending(taskID);

          if (pending || actions === true) {
            return result;
          }

          const outcomes = await readCallOutcomes(calls.log, taskID);

          const body = [
            `The approvals from call ${call.callID} have settled. See thread ${taskID}.`,
            ...outcomes,
          ].join('\n');

          return {
            ...result,
            next: 'done',
            isFinal: true,
            messages: [{ to: conversationTaskID, kind: 'report', body, replyTo: null, wake: true }],
          };
        }

        const hasApprovals = await step.actions?.probePending(taskID);

        if (hasApprovals === true) {
          await runSpeechStep(calls, step);
        }
      }

      const result = await runCallStep(step, {
        answer: (answer) => sendTurnAnswer(calls, answer),
        closeCutHandOffs: (callID, handOffIDs) => {
          closeCutHandOffs(calls, callID, handOffIDs);
        },
        endTurn: (callID) => endAskedCall(calls, callID),
      });

      if (!calls.speech?.attach) {
        return result;
      }

      const waiting = await probeOpenProposalSince(calls.log.writer.db, {
        taskID,
        afterSequence: 0,
      });

      const accepted = await step.actions?.probePending(taskID);

      if (!waiting && accepted !== true) {
        return result;
      }

      const { isFinal: _final, ...held } = result;

      return { ...held, next: accepted === true ? 'continue' : 'wait' };
    },
  };
}
