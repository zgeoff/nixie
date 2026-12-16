// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import { z } from 'zod';
import { apiImplementer } from '../api-implementer.ts';
import { readDone } from '../read-done.ts';
import { requireOwner } from '../require-owner.ts';
import type { APIPorts } from '../types.ts';
import { TASKS_LISTED_SCHEMA } from './tasks-listed-schema.ts';

// The shape tasks' stop answers, read at the port, so a change there fails loudly here.
const stoppedSchema = z.object({ kind: z.enum(['stopped', 'not-found', 'ended']) });

export function createTaskProcedures(ports: APIPorts) {
  return {
    list: apiImplementer.tasks.list.handler(async (options) => {
      const errors = options.errors;
      const owner = requireOwner(options.context, errors);
      const include = options.input.include;
      const listInput = include === undefined ? {} : { include };

      const listed = await ports.callAs(owner)('tasks.list', listInput);

      const tasks = TASKS_LISTED_SCHEMA.parse(readDone(listed, errors));

      return {
        tasks: tasks.map((task) => ({
          taskID: task.taskID,
          name: task.name,
          state: task.state,
          report: task.report,
          createdAtMs: task.createdAtMs,
          endedAtMs: task.endedAtMs,
        })),
      };
    }),

    stop: apiImplementer.tasks.stop.handler(async (options) => {
      const errors = options.errors;
      const owner = requireOwner(options.context, errors);

      const stopped = await ports.callAs(owner)('tasks.stop', { taskID: options.input.taskID });

      const value = stoppedSchema.parse(readDone(stopped, errors));

      if (value.kind === 'not-found') {
        throw errors.NOT_FOUND();
      }

      return { state: value.kind };
    }),
  };
}
