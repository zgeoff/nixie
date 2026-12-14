import { probeOpenProposalSince } from '@heynixie/proposals';
import type { CallStepHooks } from '@heynixie/sessions/runner';
import { readCallTask } from '@heynixie/tasks/runner';
import type { TasksTables } from '@heynixie/tasks/task';
import { conversationTaskID } from '@heynixie/tasks/task';
import type { CallsContext } from '../types';
import { readCall } from '../utils/read-call';
import { startReconnectWait } from '../utils/start-reconnect-wait';
import { readCallOutcomes } from './read-call-outcomes';
import { runCallStep } from './run-call-turn';
import { runSpeechStep } from './run-speech-step';

export function buildCallStepHooks(calls: CallsContext): CallStepHooks {
  return {
    clearSpeech: async () => {
      if (!calls.speech) {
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
    prompt:
      'Write an attributed closing report for the text conversation. Summarize only the supplied call, without taking further actions.',
    runStep: async (step) => {
      const taskID = step.input.taskID;
      const closing = step.input.inbox.some((record) => record.kind === 'call.closing');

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

      const result = await runCallStep(step);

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
