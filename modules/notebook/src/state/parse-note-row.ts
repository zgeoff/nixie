import type { SqlRow } from '@heynixie/core';
import invariant from 'tiny-invariant';
import type { NoteRow, NoteState } from '../types.ts';
import { parseColumn } from './parse-column.ts';

const TABLE = 'notebook_notes';

export function parseNoteRow(row: SqlRow): NoteRow {
  const state = parseColumn(row, TABLE, 'state', 'text');

  invariant(isNoteState(state), 'notebook_notes.state holds an unknown state');

  return {
    note_id: parseColumn(row, TABLE, 'note_id', 'text'),
    short_id: parseColumn(row, TABLE, 'short_id', 'text?'),
    state,
    version: parseColumn(row, TABLE, 'version', 'integer'),
    content_event_id: parseColumn(row, TABLE, 'content_event_id', 'text?'),
    is_private: parseColumn(row, TABLE, 'is_private', 'integer'),
    created_at_ms: parseColumn(row, TABLE, 'created_at_ms', 'integer'),
    edited_at_ms: parseColumn(row, TABLE, 'edited_at_ms', 'integer'),
    retired_at_ms: parseColumn(row, TABLE, 'retired_at_ms', 'integer?'),
    forgotten_at_ms: parseColumn(row, TABLE, 'forgotten_at_ms', 'integer?'),
  };
}

const STATES: readonly string[] = ['active', 'retired', 'forgotten'] satisfies NoteState[];

function isNoteState(value: string): value is NoteState {
  return STATES.includes(value);
}
