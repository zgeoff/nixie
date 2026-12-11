// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import type { RaisedSandboxLimit, TaskControl } from '@heynixie/tasks/task';
import { writeTaskControl, writeTaskLimitRaise, writeTaskResume } from '@heynixie/tasks/task';
import { match } from 'ts-pattern';
import type { APIContext } from '../types';
import { readResumeRefusal } from '../utils/resume-refusals';
import { taskRaiseHooks } from '../utils/task-raise-hooks';
import { hostImplementer } from './host-implementer';

export function createHostTaskProcedures(context: APIContext) {
  const tasks = hostImplementer.tasks;

  return {
    pause: tasks.pause.handler((options) => runHostControl(context, 'pause', options)),
    resume: tasks.resume.handler(async (options) => {
      const refusal = await readResumeRefusal(context);

      if (refusal !== null) {
        throw options.errors[refusal.code]({ message: refusal.message });
      }

      const outcome = await writeTaskResume(context, { taskID: options.input.taskID, by: 'host' });

      return toHostControlled(options.input.taskID, outcome, options.errors);
    }),
    stop: tasks.stop.handler((options) => runHostControl(context, 'stop', options)),
    restart: tasks.restart.handler((options) => runHostControl(context, 'restart', options)),
    interrupt: tasks.interrupt.handler((options) => runHostControl(context, 'interrupt', options)),

    raise: tasks.raise.handler(async (options) => {
      const { taskID, ...limits } = options.input;

      const outcome = await writeTaskLimitRaise(context, { taskID, limits });

      return match(outcome)
        .with({ status: 'raised' }, (raised) => {
          startRaisedLimitPatch(context, taskID, raised.sandboxLimit);

          return {
            taskID,
            state: raised.state,
            isPauseRequested: raised.isPauseRequested,
            turns: raised.limits.turns,
            dollars: raised.limits.dollars,
          };
        })
        .with({ reason: 'unknown_task' }, () => {
          throw options.errors.TASK_NOT_FOUND();
        })
        .with({ reason: 'not_held' }, () => {
          throw options.errors.TASK_NOT_AT_LIMIT();
        })
        .with({ reason: 'not_raised' }, () => {
          throw options.errors.LIMIT_NOT_RAISED();
        })
        .with({ reason: 'authority_moved' }, () => {
          throw options.errors.LIMIT_NOT_RAISED({ message: authorityMovedMessage(taskID) });
        })
        .exhaustive();
    }),

    close: tasks.close.handler(async (options) => {
      const outcome = await writeTaskControl(context, {
        taskID: options.input.taskID,
        control: 'close',
      });

      if (outcome.status === 'refused' && outcome.refusal.reason === 'conversation_never_closes') {
        throw options.errors.CONVERSATION_NEVER_CLOSES();
      }

      if (
        outcome.status === 'refused' &&
        outcome.refusal.reason === 'definition_task_never_closes'
      ) {
        throw options.errors.DEFINITION_TASK_NEVER_CLOSES();
      }

      return toHostControlled(options.input.taskID, outcome, options.errors);
    }),
  };
}

type HostControlProcedure = Parameters<typeof hostImplementer.tasks.pause.handler>[0];

type HostControlOptions = Parameters<HostControlProcedure>[0];

async function runHostControl(
  context: APIContext,
  control: TaskControl,
  options: HostControlOptions,
) {
  const outcome = await writeTaskControl(context, { taskID: options.input.taskID, control });

  return toHostControlled(options.input.taskID, outcome, options.errors);
}

type ControlOutcome = Awaited<ReturnType<typeof writeTaskControl>>;

function toHostControlled(
  taskID: string,
  outcome: ControlOutcome,
  errors: HostControlOptions['errors'],
) {
  if (outcome.status === 'controlled') {
    return { taskID, state: outcome.state, isPauseRequested: outcome.isPauseRequested };
  }

  throw match(outcome.refusal)
    .with({ reason: 'unknown_task' }, () => errors.TASK_NOT_FOUND())
    .with({ reason: 'not_allowed' }, (refusal) =>
      errors.TASK_STATE_REFUSED({
        message: `task ${taskID} is ${refusal.isPauseRequested ? 'running with a pause asked' : refusal.state}, which does not take this control`,
      }),
    )
    .with({ reason: 'at_limit' }, () =>
      errors.TASK_STATE_REFUSED({
        message: `task ${taskID} reached its limit, and only a raise of the limit resumes it`,
      }),
    )
    .with({ reason: 'authority_moved' }, () =>
      errors.TASK_STATE_REFUSED({ message: authorityMovedMessage(taskID) }),
    )
    .with({ reason: 'runner_lacks_control' }, () =>
      errors.RUNNER_LACKS_CONTROL({
        message: `the runner of task ${taskID} does not take this control`,
      }),
    )
    .with(
      { reason: 'conversation_never_closes' },
      { reason: 'definition_task_never_closes' },
      () => {
        throw new Error('only a close refuses the conversation or a definition task');
      },
    )
    .exhaustive();
}

function authorityMovedMessage(taskID: string): string {
  return `task ${taskID} ran under a version of its job that the approval of the job's rules does not cover, so start the job fresh instead`;
}

// The raise has committed. Each hook of a feature that is on follows it, off the call that raised.
function startRaisedLimitPatch(
  context: APIContext,
  taskID: string,
  sandboxLimit: RaisedSandboxLimit | null,
): void {
  if (sandboxLimit === null) {
    return;
  }

  for (const hook of taskRaiseHooks.list()) {
    hook(context, taskID, sandboxLimit);
  }
}
