import type { JsonObject, Parsed } from '@heynixie/core';
import { isOneOf } from '@zgeoff/std';
import { match } from 'ts-pattern';
import type { RunEndState, TaskEvent, TaskMessagedOpen } from '../types.ts';
import { parseJobEvent } from './parse-job-event.ts';

const MESSAGE_STATES = [
  'sent',
  'held',
  'next-run',
] as const satisfies readonly TaskMessagedOpen['state'][];

const ENDED_STATES = [
  'done',
  'failed',
  'interrupted',
  'stopped',
] as const satisfies readonly RunEndState[];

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
      const hop = fields['hop'];

      if (typeof nameDigest !== 'string' || nameDigest === '') {
        return invalid(kind, 'nameDigest');
      }

      if (typeof briefDigest !== 'string' || briefDigest === '') {
        return invalid(kind, 'briefDigest');
      }

      if (!Array.isArray(tools) || !tools.every((tool) => typeof tool === 'string')) {
        return invalid(kind, 'tools');
      }

      if (hop !== undefined && !isHop(hop)) {
        return invalid(kind, 'hop');
      }

      const started = {
        nameDigest,
        briefDigest,
        tools: tools.filter((tool) => typeof tool === 'string'),
      };

      return {
        kind: 'valid',
        input: { kind: named, open: hop === undefined ? started : { ...started, hop } },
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
    .with('tasks.ended', 'tasks.rested', (named) => {
      const state = fields['state'];
      const reportHop = fields['reportHop'];

      if (typeof state !== 'string' || !isOneOf(state, ENDED_STATES)) {
        return invalid(kind, 'state');
      }

      if (reportHop !== undefined && !isHop(reportHop)) {
        return invalid(kind, 'reportHop');
      }

      return {
        kind: 'valid',
        input: { kind: named, open: reportHop === undefined ? { state } : { state, reportHop } },
      };
    })
    .with('tasks.forgotten', (named) => {
      const bootID = fields['bootID'];

      return typeof bootID === 'string' && bootID !== ''
        ? { kind: 'valid', input: { kind: named, open: { bootID } } }
        : invalid(kind, 'bootID');
    })
    .with('tasks.messaged', (named) => {
      const from = fields['from'];
      const to = fields['to'];
      const hop = fields['hop'];
      const state = fields['state'];
      const wakes = fields['wakes'];

      if (typeof from !== 'string' || from === '' || typeof to !== 'string' || to === '') {
        return invalid(kind, 'from and to');
      }

      if (!isHop(hop)) {
        return invalid(kind, 'hop');
      }

      if (typeof state !== 'string' || !isOneOf(state, MESSAGE_STATES)) {
        return invalid(kind, 'state');
      }

      if (typeof wakes !== 'boolean') {
        return invalid(kind, 'wakes');
      }

      return { kind: 'valid', input: { kind: named, open: { from, to, hop, state, wakes } } };
    })
    .with('tasks.read', (named) => {
      const runEventID = fields['runEventID'];
      const messageID = fields['messageID'];

      return typeof runEventID === 'string' &&
        runEventID !== '' &&
        typeof messageID === 'string' &&
        messageID !== ''
        ? { kind: 'valid', input: { kind: named, open: { runEventID, messageID } } }
        : invalid(kind, 'runEventID and messageID');
    })
    .with('tasks.limited', (named) => {
      const hop = fields['hop'];

      return isHop(hop)
        ? { kind: 'valid', input: { kind: named, open: { hop } } }
        : invalid(kind, 'hop');
    })
    .with(
      'tasks.cleaned',
      'tasks.cleanup-due',
      'tasks.forget-ready',
      'tasks.forget-settled',
      (named) => ({
        kind: 'valid',
        input: { kind: named },
      }),
    )
    .otherwise(() => parseJobEvent(kind, fields));
}

function invalid(kind: string, field: string): Parsed<TaskEvent> {
  return { kind: 'invalid', issue: `${kind} needs a valid ${field}` };
}

function isHop(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}
