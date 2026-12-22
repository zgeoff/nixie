import type { ConversionContext } from '../types.ts';

type TasksResult =
  | {
      readonly kind: 'tasks';
      readonly subjects: readonly string[];
      readonly notes: readonly string[];
      readonly attention: readonly string[];
    }
  | {
      readonly kind: 'every-task';
      readonly notes: readonly string[];
      readonly attention: readonly string[];
    }
  | { readonly kind: 'never'; readonly reason: string };

// The v2 tasks imported from the v1 tasks a rule names. A hold naming one with no imported task
// holds every task's runs, since that task may still come from a schedule waiting as a question.
export function collectImportedTasks(
  tasks: readonly unknown[],
  role: 'grant' | 'hold',
  context: ConversionContext,
): TasksResult {
  const subjects: string[] = [];
  const notes: string[] = [];
  const missing: string[] = [];

  for (const task of tasks) {
    const taskID = typeof task === 'string' ? context.taskIDs.get(task) : undefined;

    if (taskID === undefined) {
      missing.push(String(task));
    } else {
      subjects.push(taskID);
      notes.push(`it names the task imported from v1's task ${String(task)}`);
    }
  }

  if (role === 'hold' && missing.length > 0) {
    return {
      kind: 'every-task',
      notes: [],
      attention: [
        `no v2 task was imported from v1's task ${missing.join(', ')}, and one may come from a schedule still waiting as a question, so the rule holds every task's runs`,
      ],
    };
  }

  if (subjects.length === 0) {
    return {
      kind: 'never',
      reason: `no v2 task was imported from v1's task ${missing.join(', ')}`,
    };
  }

  return {
    kind: 'tasks',
    subjects,
    notes,
    attention:
      role === 'grant' && missing.length > 0
        ? [`left out ${missing.join(', ')}: no v2 task was imported from it`]
        : [],
  };
}
