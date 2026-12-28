import type { FollowedEvent } from './types.ts';

interface ReadTask {
  readonly taskID: string;
  readonly name: string | null;
  readonly state: string;
}

interface ListedTask {
  readonly taskID: string;
  readonly name: string;
  readonly state: string;
  readonly records: string[];
}

// Each task with the kinds of its events, oldest first. The task whose last event is the newest
// comes first, so a name that 2 tasks share finds the one that changed last.
export function collectListedTasks(
  tasks: readonly ReadTask[],
  events: readonly FollowedEvent[],
): ListedTask[] {
  return tasks
    .map((task) => {
      const runs = new Set<string>();

      const own = events.filter((event) => {
        const belongs = isTaskEvent(event, task.taskID);

        if (event.subject.type !== 'tasks.run') {
          return belongs;
        }

        if (belongs && event.kind === 'tasks.run-opened') {
          runs.add(event.subject.id);
        }

        return belongs || runs.has(event.subject.id);
      });

      return {
        lastSequence: own.at(-1)?.sequence ?? 0,
        listed: {
          taskID: task.taskID,
          name: task.name ?? '',
          state: task.state,
          records: own.map((event) => event.kind),
        },
      };
    })
    .toSorted((one, other) => other.lastSequence - one.lastSequence)
    .map((entry) => entry.listed);
}

// A task that starts fresh has a thread per run, each under the task's own.
function isTaskEvent(event: FollowedEvent, taskID: string): boolean {
  const thread = `tasks/${taskID}`;

  return (
    event.subject.id === taskID ||
    event.threadID === thread ||
    event.threadID?.startsWith(`${thread}/`) === true
  );
}
