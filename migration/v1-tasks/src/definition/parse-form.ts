import { isRecord } from '@zgeoff/std';
import type { PlannedTask, V1VersionRow } from '../types';
import { collectDroppedSettings } from './collect-dropped-settings';
import { parseJson } from './parse-json';
import { toTexts } from './to-texts';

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
  readonly model: PlannedTask['model'];
  readonly skills: PlannedTask['skills'];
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

  const model = form['model'];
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
    model: typeof model === 'string' ? model : null,
    skills: toTexts(form['skills']),
  };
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
