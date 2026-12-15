import type { JSONObject } from '@heynixie/log/records';
import type { TaskControl } from '@heynixie/task-control';
import { pickResolvedControls } from '../runner/pick-resolved-controls';
import type { TaskRunnerDefinition } from '../runner/types';
import type { TasksContext } from '../types';

export interface ListedRunnerView {
  // the key of the runner that runs the task, or '' when none does
  readonly runner: string;
  readonly controls: readonly TaskControl[];
  readonly fields: JSONObject;
}

// What the runner of each task adds to the task's listing: its key, `limits: null` when the runner
// sets no meter, and the fields the runner's own `listFields` gives.
export async function readListedRunnerFields(
  context: Pick<TasksContext, 'log' | 'runners'>,
  taskIDs: readonly string[],
): Promise<ReadonlyMap<string, ListedRunnerView>> {
  const views = new Map<string, ListedRunnerView>();
  const definitions = new Map<string, { definition: TaskRunnerDefinition; taskIDs: string[] }>();

  const resolutions = await context.runners.resolveMany(context, taskIDs);

  for (const [taskID, resolution] of resolutions) {
    if (resolution.status === 'found') {
      const entry = definitions.get(resolution.definition.key) ?? {
        definition: resolution.definition,
        taskIDs: [],
      };

      entry.taskIDs.push(taskID);
      definitions.set(resolution.definition.key, entry);
    } else {
      const key = resolution.status === 'unknown' ? resolution.key : '';

      views.set(taskID, { runner: key, controls: pickResolvedControls(resolution), fields: {} });
    }
  }

  for (const entry of definitions.values()) {
    const read = await readEntryFields(context, entry);

    for (const taskID of entry.taskIDs) {
      views.set(taskID, {
        runner: entry.definition.key,
        controls: entry.definition.controls,
        fields: { ...buildLimitsField(entry.definition), ...read.get(taskID) },
      });
    }
  }

  return views;
}

interface RunnerEntry {
  readonly definition: TaskRunnerDefinition;
  readonly taskIDs: readonly string[];
}

function readEntryFields(
  context: Pick<TasksContext, 'log'>,
  entry: RunnerEntry,
): Promise<ReadonlyMap<string, JSONObject>> {
  if (entry.definition.listFields === null) {
    return Promise.resolve(new Map());
  }

  return entry.definition.listFields(context, entry.taskIDs);
}

function buildLimitsField(definition: TaskRunnerDefinition): { limits?: null } {
  return definition.meters.length === 0 ? { limits: null } : {};
}
