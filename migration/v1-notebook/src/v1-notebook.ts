import { importEvents } from '@heynixie/events/import';
import { NOTE_SUBJECT_TYPE } from '@heynixie/notebook';
import type {
  FeatureImporter,
  ImportReport,
  Mismatch,
  Refusal,
  StagedStore,
  V1Source,
} from '@heynixie/v1-import/extension';
import { buildNotebookEvents } from './build-notebook-events';
import { collectNotebookMismatches } from './collect-notebook-mismatches';
import type { StagedNoteEvent } from './collect-notebook-mismatches';
import { collectProjectionMismatches } from './collect-projection-mismatches';
import { collectNotebookPlan } from './plan/collect-notebook-plan';
import { readStagedNotebookSource } from './read-staged-notebook-source';
import { readV1NotebookSource } from './read-v1-notebook-source';
import type { NotebookPlan } from './types';

// Imports the v1 notebook into the notebook feature: each note keeps its ID, short ID, versions,
// privacy, links and retirement, and a forgotten note arrives forgotten. check reads the v1 tables;
// run and verify read each note's content from the staged history, and never decrypt.
export function v1Notebook(): FeatureImporter {
  return {
    name: 'notebook',
    tables: ['notebook_notes', 'notebook_versions', 'notebook_links'],
    check: (source) => Promise.resolve(readRefusals(source)),
    run: (source, target) => Promise.resolve(runNotebookImport(source, target)),
    verify: (source, target) => Promise.resolve(readMismatches(source, target)),
  };
}

function readRefusals(source: V1Source): readonly Refusal[] {
  return collectNotebookPlan(readV1NotebookSource(source)).refusals;
}

// Content the history holds damaged, such as a kept note whose text was erased, refuses the import
// through verify, so run writes nothing for it and the general importer removes the target.
function runNotebookImport(source: V1Source, target: StagedStore): ImportReport {
  const plan = readStagedPlan(source, target);

  if (plan.refusals.length > 0) {
    return { counts: {}, excluded: [] };
  }

  const records = buildNotebookEvents(
    plan,
    readIdentity(target, () => crypto.randomUUID()),
  );

  // A link to a note v1 forgot arrives as v2's forget of that note leaves it: erased, with the
  // history record of its reason erased too.
  const result = target.transaction((sql, log) => {
    const imported = importEvents(sql, log, records);

    for (const sequence of plan.historyToErase) {
      const eventID = target.eventIDOf(sequence);

      if (imported.kind !== 'refused' && log.readPayload(sql, eventID).kind === 'present') {
        log.erase(
          sql,
          { eventID },
          { actorID: target.actors.systemID, atMs: source.head.recordedAtMs },
        );
      }
    }

    return imported;
  });

  if (result.kind === 'refused') {
    throw new Error(
      `the event log refused an imported notebook event (${result.reason}): ${result.detail}`,
    );
  }

  return {
    counts: {
      'notebook.notes': plan.notes.filter((note) => !note.isForgotten).length,
      'notebook.private': plan.notes.filter(
        (note) => !note.isForgotten && note.versions.at(-1)?.isPrivate === true,
      ).length,
      'notebook.retired': plan.notes.filter((note) => !note.isForgotten && note.retirement !== null)
        .length,
      'notebook.forgotten': plan.notes.filter((note) => note.isForgotten).length,
      'notebook.versions': plan.notes.reduce((sum, note) => sum + note.versions.length, 0),
      'notebook.links': plan.links.filter((link) => !link.isForgotten).length,
      'notebook.readMarksDropped': plan.readMarksDropped,
    },
    excluded: plan.excluded,
    erasedHistory: plan.historyToErase,
  };
}

function readStagedPlan(source: V1Source, target: StagedStore): NotebookPlan {
  return collectNotebookPlan(readStagedNotebookSource(readV1NotebookSource(source), target));
}

// When the history import erased a v1 record, the notebook event copied from it is erased at the
// same time.
function readIdentity(target: StagedStore, newID: () => string) {
  return {
    actors: target.actors,
    eventIDOf: (sequence: number) => target.eventIDOf(sequence),
    erasedAtOf: (sequence: number) =>
      target.transaction((sql, log) => {
        const event = log.readEvent(sql, target.eventIDOf(sequence));

        return event?.payload.kind === 'erased' ? event.payload.erasedAtMs : null;
      }),
    newID,
  };
}

function readMismatches(source: V1Source, target: StagedStore): readonly Mismatch[] {
  const plan = readStagedPlan(source, target);

  if (plan.refusals.length > 0) {
    return plan.refusals.map((refusal) => ({ what: refusal.code, detail: refusal.detail }));
  }

  const expected = buildNotebookEvents(
    plan,
    readIdentity(target, () => 'verify'),
  );

  const noteIDs = [...new Set(expected.map((record) => record.subject.id))];

  const staged = target.transaction(
    (sql, log) =>
      new Map(
        noteIDs.map((noteID): [string, StagedNoteEvent[]] => [
          noteID,
          log
            .read(sql, { subject: { type: NOTE_SUBJECT_TYPE, id: noteID }, limit: 10_000 })
            .filter((event) => event.kind.startsWith('notebook.'))
            .map((event) => {
              const payload = log.readPayload(sql, event.eventID);

              return {
                kind: event.kind,
                atMs: event.atMs,
                actorID: event.actorID,
                origin: event.origin,
                references: event.references,
                open: event.open,
                payload: payload.kind === 'present' ? payload.payload : null,
              };
            }),
        ]),
      ),
  );

  const projected = target.transaction((sql) =>
    plan.notes.map((note) => {
      const row = sql.get(
        'SELECT version, state, is_private FROM notebook_notes WHERE note_id = ?',
        note.noteID,
      );

      return {
        noteID: note.noteID,
        row:
          row === undefined
            ? undefined
            : { version: row['version'], state: row['state'], isPrivate: row['is_private'] },
      };
    }),
  );

  const unerased = target.transaction((sql, log) =>
    plan.historyToErase.filter(
      (sequence) => log.readPayload(sql, target.eventIDOf(sequence)).kind !== 'erased',
    ),
  );

  return [
    ...collectNotebookMismatches(expected, staged),
    ...collectProjectionMismatches(plan.notes, projected),
    ...unerased.map((sequence) => ({
      what: 'link-history-kept',
      detail: `v1 record ${sequence}, the reason of a link to a forgotten note, is still readable in the staged history`,
    })),
  ];
}
