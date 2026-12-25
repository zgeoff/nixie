import { isRecord } from '@zgeoff/std';
import type { PlannedTask, V1VersionRow } from '../types';
import { collectDroppedSettings } from './collect-dropped-settings';
import { parseJson } from './parse-json';

type V1Memory = 'none' | 'read' | 'self_notes';

// What a v1 definition set, as far as its task in v2 needs it.
export interface Form {
  readonly name: string;
  readonly brief: string;
  readonly tools: readonly string[] | undefined;
  readonly isOngoing: boolean;
  readonly hasPersona: boolean;
  readonly memory: V1Memory;
  readonly dropped: readonly string[];

  // The definition as v1 stored it.
  readonly stored: Readonly<Record<string, unknown>>;
  readonly report: PlannedTask['report'];
  readonly limits: PlannedTask['limits'];

  // The most calls of each tool in a run, by its v1 name.
  readonly calls: Readonly<Record<string, number>>;
}

// The brief a v1 run read: the form's brief, then the folder's instructions when it holds any.
// One that only a message starts comes over like one that keeps its context, because in v2 only such a task
// rests until you write to it.
export function parseForm(version: V1VersionRow, startsOn: 'time' | 'message'): Form | null {
  const stored = parseJson(version.form);

  const form =
    startsOn === 'message' && isRecord(stored) ? { ...stored, context: 'continuing' } : stored;

  const files = parseJson(version.files);

  if (!isRecord(form) || !isRecord(files)) {
    return null;
  }

  const name = form['name'];
  const brief = form['brief'];
  const tools = form['tools'];

  if (typeof name !== 'string' || typeof brief !== 'string') {
    return null;
  }

  if (
    tools !== undefined &&
    !(Array.isArray(tools) && tools.every((tool) => typeof tool === 'string'))
  ) {
    return null;
  }

  const limits = parseLimits(form['limits']);
  const calls = parseCalls(form['maxCalls']);

  if (limits === null || calls === null) {
    return null;
  }

  const path = `tasks/${version.definition_id}/instructions.md`;
  const instructions = files[path];
  const body = typeof instructions === 'string' ? normalizeInstructions(instructions) : '';

  return {
    name,
    brief: body === '' ? brief : `${brief}\n\n${body}`,
    tools: tools?.filter((tool) => typeof tool === 'string'),
    isOngoing: form['context'] === 'continuing',
    hasPersona: form['persona'] !== 'none',
    memory: parseMemory(form['memory']),
    dropped: collectDroppedSettings(form),
    stored: form,
    report: parseReport(form['report']),
    limits,
    calls,
  };
}

// Each limit a v1 definition sets replaces the deployment's default, as v1 read it.
function parseLimits(value: unknown): PlannedTask['limits'] | null {
  if (value === undefined) {
    return {};
  }

  if (!isRecord(value)) {
    return null;
  }

  const turns = value['turns'];
  const dollars = value['dollars'];
  const isTurns = turns === undefined || (Number.isInteger(turns) && Number(turns) > 0);
  const isDollars = dollars === undefined || (typeof dollars === 'number' && dollars > 0);

  if (!isTurns || !isDollars) {
    return null;
  }

  return {
    ...(typeof turns === 'number' ? { turns } : {}),
    ...(typeof dollars === 'number' ? { dollars } : {}),
  };
}

function parseCalls(value: unknown): Form['calls'] | null {
  if (value === undefined) {
    return {};
  }

  if (!isRecord(value)) {
    return null;
  }

  const calls: Record<string, number> = {};

  for (const [name, most] of Object.entries(value)) {
    if (typeof most !== 'number' || !Number.isInteger(most) || most < 1) {
      return null;
    }

    calls[name] = most;
  }

  return calls;
}

// v1's own clean-up of a definition's instructions file.
function normalizeInstructions(text: string): string {
  return text
    .replace(/^\u{FEFF}/u, '')
    .replaceAll(/\r\n?/gu, '\n')
    .normalize('NFC')
    .replace(/\n+$/u, '');
}

// v1 gave a task no memory unless its definition asked for some.
function parseMemory(value: unknown): V1Memory {
  return value === 'read' || value === 'self_notes' ? value : 'none';
}

// v1 held a report for the next turn unless its definition said otherwise.
function parseReport(value: unknown): PlannedTask['report'] {
  return value === 'wake' || value === 'none' ? value : 'next-turn';
}
