import type { Trigger } from '@heynixie/timers';

interface JobLimits {
  readonly turns: number | null;
  readonly dollars: number | null;
}

export interface ScheduledJob {
  readonly trigger: Trigger;
  readonly tools: readonly string[];
  readonly limits: JobLimits;
  readonly nextFireAtMs: number | null;
}

export interface AskedJob {
  // The checked trigger, whose schedule has its start date filled from the time of the call.
  readonly trigger: Trigger;

  // Whether the call named the schedule's start date, so a filled one is compared at all.
  readonly isStartGiven: boolean;
  readonly tools: readonly string[];
  readonly limits: JobLimits;
}

// Pure. What to tell the caller who schedules a job again under the same name and brief: null when
// the call asks for the job as it is, or that the job stays as it was and what the call would
// change, as the tests show.
export function pickRepeatSentence(job: ScheduledJob, asked: AskedJob): string | null {
  const changes = collectChanges(job, asked);

  if (changes.length === 0) {
    return null;
  }

  // The time stays out of the sentence: the result's own time field reaches the model in the user's
  // zone, in a form it can pass back.
  return `It is already scheduled as this result shows. Unschedule it first to change ${joinChanges(changes)}.`;
}

type Change = 'time' | 'schedule' | 'tools' | 'limits';

function collectChanges(job: ScheduledJob, asked: AskedJob): readonly Change[] {
  const changes: Change[] = [];
  const triggerChange = pickTriggerChange(job.trigger, asked);

  if (triggerChange !== null) {
    changes.push(triggerChange);
  }

  if ([...job.tools].toSorted().join('\n') !== [...asked.tools].toSorted().join('\n')) {
    changes.push('tools');
  }

  if (job.limits.turns !== asked.limits.turns || job.limits.dollars !== asked.limits.dollars) {
    changes.push('limits');
  }

  return changes;
}

function pickTriggerChange(stored: Trigger, asked: AskedJob): 'time' | 'schedule' | null {
  if ('at' in stored && 'at' in asked.trigger) {
    return Date.parse(stored.at) === Date.parse(asked.trigger.at) ? null : 'time';
  }

  if ('schedule' in stored && 'schedule' in asked.trigger) {
    const askedSchedule = asked.isStartGiven
      ? asked.trigger.schedule
      : {
          ...asked.trigger.schedule,
          repeat: { ...asked.trigger.schedule.repeat, starts: stored.schedule.repeat.starts },
        };

    return toCanonicalJSON(stored.schedule) === toCanonicalJSON(askedSchedule) ? null : 'schedule';
  }

  return 'schedule';
}

// JSON with each object's keys sorted and undefined fields left out, so 2 equal schedules match
// whatever order their fields came in.
function toCanonicalJSON(value: unknown): string {
  return JSON.stringify(value, (_, item: unknown) =>
    item !== null && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(
          Object.entries(item).toSorted(([left], [right]) => (left < right ? -1 : 1)),
        )
      : item,
  );
}

function joinChanges(changes: readonly Change[]): string {
  const named = changes.map((change) => `the ${change}`);
  const last = named.at(-1) ?? '';

  return named.length === 1 ? last : `${named.slice(0, -1).join(', ')} and ${last}`;
}
