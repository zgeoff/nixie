import type { Parsed } from '@heynixie/core';
import { isRecord } from '@zgeoff/std';
import { parseTrigger } from '../schedule/parse/parse-trigger.ts';
import type { ScheduleTaskInput } from '../types.ts';
import { parseStartTaskInput } from './parse-start-task-input.ts';

// The name, the brief and the tools of a start, and exactly one of at or schedule. A schedule takes
// the repeat shape: the v1 shape comes in only through an import.
export function parseScheduleTaskInput(input: unknown): Parsed<ScheduleTaskInput> {
  const task = parseStartTaskInput(input);

  if (task.kind === 'invalid' || !isRecord(input)) {
    return task.kind === 'invalid' ? task : { kind: 'invalid', issue: 'send an object' };
  }

  const at = input['at'];
  const schedule = input['schedule'];

  if ((at === undefined) === (schedule === undefined)) {
    return {
      kind: 'invalid',
      issue: 'set exactly one of at, for one time, or schedule, to repeat',
    };
  }

  const given = at === undefined ? { schedule } : { at };
  const trigger = parseTrigger(given);

  if (trigger.kind === 'invalid') {
    return trigger;
  }

  if ('schedule' in trigger.input && !('repeat' in trigger.input.schedule)) {
    return {
      kind: 'invalid',
      issue: 'set schedule.repeat, such as { frequency: "daily", at: ["09:00"] }',
    };
  }

  return { kind: 'valid', input: { ...task.input, ...trigger.input } };
}
