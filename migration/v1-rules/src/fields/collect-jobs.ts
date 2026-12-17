import type { ConversionContext } from '../types.ts';

type TasksResult =
  | {
      readonly kind: 'jobs';
      readonly subjects: readonly string[];
      readonly notes: readonly string[];
      readonly attention: readonly string[];
    }
  | {
      readonly kind: 'every-job';
      readonly notes: readonly string[];
      readonly attention: readonly string[];
    }
  | { readonly kind: 'never'; readonly reason: string };

// The v2 jobs imported from the v1 tasks a rule names. A hold naming a task with no imported job
// holds every job's runs, since that job may still come from a schedule waiting as a question.
export function collectJobs(
  tasks: readonly unknown[],
  role: 'grant' | 'hold',
  context: ConversionContext,
): TasksResult {
  const subjects: string[] = [];
  const notes: string[] = [];
  const missing: string[] = [];

  for (const task of tasks) {
    const jobID = typeof task === 'string' ? context.jobIDs.get(task) : undefined;

    if (jobID === undefined) {
      missing.push(String(task));
    } else {
      subjects.push(jobID);
      notes.push(`it names the job imported from v1's task ${String(task)}`);
    }
  }

  if (role === 'hold' && missing.length > 0) {
    return {
      kind: 'every-job',
      notes: [],
      attention: [
        `no v2 job was imported from v1's task ${missing.join(', ')}, and one may come from a schedule still waiting as a question, so the rule holds every job's runs`,
      ],
    };
  }

  if (subjects.length === 0) {
    return {
      kind: 'never',
      reason: `no v2 job was imported from v1's task ${missing.join(', ')}`,
    };
  }

  return {
    kind: 'jobs',
    subjects,
    notes,
    attention:
      role === 'grant' && missing.length > 0
        ? [`left out ${missing.join(', ')}: no v2 job was imported from it`]
        : [],
  };
}
