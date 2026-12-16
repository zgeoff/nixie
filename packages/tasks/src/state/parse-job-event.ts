import type { JsonObject, Parsed } from '@heynixie/core';
import { isOneOf } from '@zgeoff/std';
import { match } from 'ts-pattern';
import { parseTrigger } from '../schedule/parse/parse-trigger.ts';
import type { TaskEvent } from '../types.ts';
import { parseArmedTimer } from './parse-armed-timer.ts';

const SKIP_REASONS = ['too-late', 'catch-up-off', 'window-closed'] as const;

// The open fields of a job's events.
export function parseJobEvent(kind: string, fields: JsonObject): Parsed<TaskEvent> {
  const armed = parseArmedTimer(fields['armed']);

  return match(kind)
    .returnType<Parsed<TaskEvent>>()
    .with('tasks.scheduled', (named) => {
      const taskID = fields['taskID'];
      const nameDigest = fields['nameDigest'];
      const briefDigest = fields['briefDigest'];
      const tools = fields['tools'];
      const trigger = parseTrigger(fields['trigger']);
      const afterMs = fields['afterMs'];

      if (typeof taskID !== 'string' || taskID === '') {
        return invalid(kind, 'taskID');
      }

      if (typeof nameDigest !== 'string' || typeof briefDigest !== 'string') {
        return invalid(kind, 'nameDigest and briefDigest');
      }

      if (!Array.isArray(tools) || !tools.every((tool) => typeof tool === 'string')) {
        return invalid(kind, 'tools');
      }

      if (trigger.kind === 'invalid' || typeof afterMs !== 'number' || armed === null) {
        return invalid(kind, 'trigger, afterMs and armed');
      }

      const open = {
        taskID,
        nameDigest,
        briefDigest,
        tools: tools.filter((tool) => typeof tool === 'string'),
        trigger: trigger.input,
        afterMs,
        armed,
      };

      return { kind: 'valid', input: { kind: named, open } };
    })
    .with('tasks.fired', (named) => {
      const slotMs = fields['slotMs'];
      const missedCount = fields['missedCount'];
      const taskID = fields['taskID'];

      if (typeof slotMs !== 'number' || typeof missedCount !== 'number' || armed === null) {
        return invalid(kind, 'slotMs, missedCount and armed');
      }

      if (typeof taskID !== 'string' || taskID === '') {
        return invalid(kind, 'taskID');
      }

      return {
        kind: 'valid',
        input: { kind: named, open: { slotMs, missedCount, taskID, armed } },
      };
    })
    .with('tasks.skipped', (named) => {
      const slotMs = fields['slotMs'];
      const missedCount = fields['missedCount'];
      const reason = fields['reason'];

      if (typeof slotMs !== 'number' || typeof missedCount !== 'number' || armed === null) {
        return invalid(kind, 'slotMs, missedCount and armed');
      }

      if (typeof reason !== 'string' || !isOneOf(reason, SKIP_REASONS)) {
        return invalid(kind, 'reason');
      }

      return {
        kind: 'valid',
        input: { kind: named, open: { slotMs, missedCount, reason, armed } },
      };
    })
    .with('tasks.queued', (named) => {
      const slotMs = fields['slotMs'];
      const missedCount = fields['missedCount'];

      if (typeof slotMs !== 'number' || typeof missedCount !== 'number' || armed === null) {
        return invalid(kind, 'slotMs, missedCount and armed');
      }

      return { kind: 'valid', input: { kind: named, open: { slotMs, missedCount, armed } } };
    })
    .with('tasks.waited', (named) =>
      armed === null
        ? invalid(kind, 'armed')
        : { kind: 'valid', input: { kind: named, open: { armed } } },
    )
    .with('tasks.unscheduled', (named) => ({ kind: 'valid', input: { kind: named } }))
    .otherwise(() => ({ kind: 'invalid', issue: `${kind} is not a tasks event` }));
}

function invalid(kind: string, field: string): Parsed<TaskEvent> {
  return { kind: 'invalid', issue: `${kind} needs a valid ${field}` };
}
