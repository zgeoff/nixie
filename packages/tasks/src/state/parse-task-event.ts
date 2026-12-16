import type { JsonObject, Parsed } from '@heynixie/core';
import { isOneOf } from '@zgeoff/std';
import { match } from 'ts-pattern';
import type { TaskEvent, TaskState } from '../types.ts';

const ENDED_STATES = [
  'done',
  'failed',
  'interrupted',
  'stopped',
] as const satisfies readonly Exclude<TaskState, 'running'>[];

// Checks one event's kind and open fields against the public event shapes. The projection applies
// only what passes, and an importer can check what it builds before appending it.
export function parseTaskEvent(kind: string, open: JsonObject | null): Parsed<TaskEvent> {
  const fields = open ?? {};

  return match(kind)
    .returnType<Parsed<TaskEvent>>()
    .with('tasks.started', (named) => {
      const nameDigest = fields['nameDigest'];
      const briefDigest = fields['briefDigest'];
      const tools = fields['tools'];

      if (typeof nameDigest !== 'string' || nameDigest === '') {
        return invalid(kind, 'nameDigest');
      }

      if (typeof briefDigest !== 'string' || briefDigest === '') {
        return invalid(kind, 'briefDigest');
      }

      if (!Array.isArray(tools) || !tools.every((tool) => typeof tool === 'string')) {
        return invalid(kind, 'tools');
      }

      return {
        kind: 'valid',
        input: {
          kind: named,
          open: {
            nameDigest,
            briefDigest,
            tools: tools.filter((tool) => typeof tool === 'string'),
          },
        },
      };
    })
    .with('tasks.replied', (named) => {
      const key = fields['key'];
      const final = fields['final'];

      if (typeof key !== 'string' || key === '') {
        return invalid(kind, 'key');
      }

      if (typeof final !== 'boolean') {
        return invalid(kind, 'final');
      }

      return { kind: 'valid', input: { kind: named, open: { key, final } } };
    })
    .with('tasks.ended', (named) => {
      const state = fields['state'];

      if (typeof state !== 'string' || !isOneOf(state, ENDED_STATES)) {
        return invalid(kind, 'state');
      }

      return { kind: 'valid', input: { kind: named, open: { state } } };
    })
    .with('tasks.cleaned', 'tasks.cleanup-due', (named) => ({
      kind: 'valid',
      input: { kind: named },
    }))
    .otherwise(() => ({ kind: 'invalid', issue: `${kind} is not a tasks event` }));
}

function invalid(kind: string, field: string): Parsed<TaskEvent> {
  return { kind: 'invalid', issue: `${kind} needs a valid ${field}` };
}
