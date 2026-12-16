import type { EventEnvelope, ProjectedEvent, Projection, Sql } from '@heynixie/core';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { NOTEBOOK_EVENT_KINDS, NOTE_SUBJECT_TYPE } from '../constants.ts';
import type { NoteContent } from '../types.ts';
import { collectCopiedFrom } from './collect-copied-from.ts';
import { parseNotebookEvent } from './parse-notebook-event.ts';

// Reads only the event and the notebook tables, never the clock, so a rebuild gives the same rows.
// It keeps structure only: IDs, versions, privacy, times, actors and links. The text stays sealed in
// the events, and each note keeps the ID of the event that holds its current content.
export const notebookProjection: Projection = {
  owner: 'notebook',
  name: 'notes',
  version: '1',
  kinds: NOTEBOOK_EVENT_KINDS,

  reset(sql) {
    sql.run('DELETE FROM notebook_notes');
    sql.run('DELETE FROM notebook_versions');
    sql.run('DELETE FROM notebook_links');
    sql.run('DELETE FROM notebook_note_events');
    sql.run('DELETE FROM notebook_copies');
  },

  apply(sql, event) {
    applyNotebookEvent(sql, event);
  },

  forget(sql, event) {
    forgetNotebookEvent(sql, event);
  },
};

function applyNotebookEvent(sql: Sql, event: ProjectedEvent): void {
  const parsed = parseNotebookEvent(event.kind, event.data);

  invariant(parsed.kind === 'valid', () => `notebook projection got a bad event ${event.eventID}`);

  const noteID = event.subject.id;
  const copiedFrom = collectCopiedFrom(event).at(0) ?? null;

  writeEventOwnership(sql, event);

  match(parsed.input)
    .with({ kind: 'notebook.written' }, (written) => {
      const payload = written.payload;

      invariant(payload.noteID === noteID, 'notebook.written subject must be its note');

      sql.run(
        `INSERT INTO notebook_notes
          (note_id, short_id, state, version, content_event_id, is_private, created_at_ms, edited_at_ms)
          VALUES (?, ?, 'active', 1, ?, ?, ?, ?)`,
        noteID,
        payload.shortID,
        event.eventID,
        toFlag(payload.isPrivate),
        event.atMs,
        event.atMs,
      );

      writeVersionRow(sql, event, { version: 1, content: payload, copiedFrom });
    })
    .with({ kind: 'notebook.edited' }, (edited) => {
      const payload = edited.payload;

      sql.run(
        `UPDATE notebook_notes SET version = ?, content_event_id = ?, is_private = ?, edited_at_ms = ?
          WHERE note_id = ? AND state IN ('active', 'retired')`,
        payload.version,
        event.eventID,
        toFlag(payload.isPrivate),
        event.atMs,
        noteID,
      );

      writeVersionRow(sql, event, { version: payload.version, content: payload, copiedFrom });
    })
    .with({ kind: 'notebook.retired' }, () => {
      sql.run(
        "UPDATE notebook_notes SET state = 'retired', retired_at_ms = ? WHERE note_id = ? AND state = 'active'",
        event.atMs,
        noteID,
      );
    })
    .with({ kind: 'notebook.linked' }, (linked) => {
      const payload = linked.payload;
      const to = payload.to;
      const targetID = to.kind === 'note' ? to.noteID : to.eventID;

      sql.run(
        `INSERT INTO notebook_links
          (link_id, from_note_id, target_kind, target_id, type, at_ms, copied_from, target_note_id)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        event.eventID,
        noteID,
        to.kind,
        targetID,
        payload.type,
        event.atMs,
        copiedFrom,
        findTargetNote(event),
      );
    })
    .exhaustive();
}

// Records which note an event belongs to, and the history events it was copied from, so a link to
// one of the note's events, or to a record copied into it, resolves to the note. Forget writes the
// same rows from the envelope, so a rebuild and the live path agree.
function writeEventOwnership(sql: Sql, event: EventEnvelope): void {
  sql.run(
    'INSERT OR IGNORE INTO notebook_note_events (event_id, note_id) VALUES (?, ?)',
    event.eventID,
    event.subject.id,
  );

  for (const source of collectCopiedFrom(event)) {
    sql.run(
      'INSERT OR IGNORE INTO notebook_copies (event_id, note_id, copied_from) VALUES (?, ?, ?)',
      event.eventID,
      event.subject.id,
      source,
    );
  }
}

function toFlag(value: boolean): number {
  return value ? 1 : 0;
}

interface VersionFacts {
  readonly version: number;
  readonly content: NoteContent;
  readonly copiedFrom: string | null;
}

function writeVersionRow(sql: Sql, event: ProjectedEvent, facts: VersionFacts): void {
  sql.run(
    `INSERT INTO notebook_versions
      (note_id, version, event_id, at_ms, actor_id, is_private, copied_from)
      SELECT ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM notebook_notes WHERE note_id = ?)`,
    event.subject.id,
    facts.version,
    event.eventID,
    event.atMs,
    event.actorID,
    toFlag(facts.content.isPrivate),
    facts.copiedFrom,
    event.subject.id,
  );
}

// The note a link points at, or the note that owns the event it cites; null for an event outside
// the notebook.
function findTargetNote(event: EventEnvelope): string | null {
  const reference = event.references.find(
    (candidate) => candidate.role === 'copies' && candidate.target.type === NOTE_SUBJECT_TYPE,
  );

  return reference?.target.id ?? null;
}

// Erasing a written or edited event leaves a forgotten stub built from the envelope alone, so a
// rebuild and the live path agree. Only a whole-note forget erases a retirement, and the stub
// already drops it.
function forgetNotebookEvent(sql: Sql, event: EventEnvelope): void {
  if (event.subject.type !== NOTE_SUBJECT_TYPE) {
    return;
  }

  writeEventOwnership(sql, event);

  if (event.kind === 'notebook.linked') {
    sql.run('DELETE FROM notebook_links WHERE link_id = ?', event.eventID);

    return;
  }

  if (event.kind !== 'notebook.written' && event.kind !== 'notebook.edited') {
    return;
  }

  const version = event.open?.['version'];
  const shortID = event.open?.['shortID'];
  const forgottenAtMs = event.payload.kind === 'erased' ? event.payload.erasedAtMs : null;
  const knownShortID = typeof shortID === 'string' ? shortID : null;

  invariant(typeof version === 'number', `notebook event ${event.eventID} lacks its version`);

  sql.run(
    `INSERT INTO notebook_notes
      (note_id, short_id, state, version, is_private, created_at_ms, edited_at_ms, forgotten_at_ms)
      VALUES (?, ?, 'forgotten', ?, 0, ?, ?, ?)
      ON CONFLICT (note_id) DO UPDATE SET
        state = 'forgotten', content_event_id = NULL, is_private = 0,
        retired_at_ms = NULL, forgotten_at_ms = excluded.forgotten_at_ms,
        short_id = COALESCE(excluded.short_id, short_id),
        version = MAX(version, excluded.version),
        created_at_ms = MIN(created_at_ms, excluded.created_at_ms),
        edited_at_ms = MAX(edited_at_ms, excluded.edited_at_ms)`,
    event.subject.id,
    knownShortID,
    version,
    event.atMs,
    event.atMs,
    forgottenAtMs,
  );

  sql.run(
    `INSERT INTO notebook_versions
      (note_id, version, event_id, at_ms, actor_id, is_private, copied_from)
      VALUES (?, ?, ?, ?, ?, 0, ?)
      ON CONFLICT (note_id, version) DO UPDATE SET is_private = 0`,
    event.subject.id,
    version,
    event.eventID,
    event.atMs,
    event.actorID,
    collectCopiedFrom(event).at(0) ?? null,
  );
}
