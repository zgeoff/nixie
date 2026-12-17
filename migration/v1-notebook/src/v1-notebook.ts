import type { EventLog } from '@heynixie/events';
import { importEvents } from '@heynixie/events/import';
import { NOTE_SUBJECT_TYPE } from '@heynixie/notebook/import';
import type { ReadTransaction } from '@heynixie/storage';
import type {
  FeatureImporter,
  ImportReport,
  Mismatch,
  Refusal,
  StagedStore,
  TableAccount,
  V1Source,
} from '@heynixie/v1-import/extension';
import { buildNotebookEvents } from './build-notebook-events';
import type { EventIdentity } from './build-notebook-events';
import { collectNotebookMismatches } from './collect-notebook-mismatches';
import type { StagedNoteEvent } from './collect-notebook-mismatches';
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
    run: (source, target) => runNotebookImport(source, target),
    verify: (source, target) => readMismatches(source, target),
  };
}

function readRefusals(source: V1Source): readonly Refusal[] {
  return collectNotebookPlan(readV1NotebookSource(source)).refusals;
}

// What only the staged history shows, such as a kept note whose newest text is lost, refuses the
// import from run, so run writes nothing and the general importer leaves no target.
async function runNotebookImport(source: V1Source, target: StagedStore): Promise<ImportReport> {
  const plan = await readStagedPlan(source, target);

  if (plan.refusals.length > 0) {
    return {
      counts: {},
      accounted: collectNotebookAccounts(plan),
      excluded: plan.excluded,
      refusals: plan.refusals,
    };
  }

  const identity = await readIdentity(plan, target, () => crypto.randomUUID());

  const records = buildNotebookEvents(plan, identity);

  // A link to a note v1 forgot arrives as v2's forget of that note leaves it: erased, with the
  // history record of its reason erased too.
  const result = await target.write(async (tx, log) => {
    const imported = await importEvents(tx, log, records);

    if (imported.kind === 'refused') {
      return imported;
    }

    for (const sequence of plan.historyToErase) {
      const eventID = target.eventIDOf(sequence);

      const payload = await log.readPayload(tx, eventID);

      if (payload.kind === 'present') {
        await log.erase(
          tx,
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
      'notebook.notesSkipped': sumExcluded(plan, 'notebook_notes'),
      'notebook.versionsSkipped': sumExcluded(plan, 'notebook_versions'),
      'notebook.linksSkipped': sumExcluded(plan, 'notebook_links'),
      'notebook.linkReasonsLost': plan.links.filter((link) => link.isReasonLost).length,
      'notebook.readMarksDropped': plan.readMarksDropped,
    },
    accounted: collectNotebookAccounts(plan),
    excluded: plan.excluded,
    erasedHistory: plan.historyToErase,
  };
}

async function readStagedPlan(source: V1Source, target: StagedStore): Promise<NotebookPlan> {
  const staged = await readStagedNotebookSource(readV1NotebookSource(source), target);

  return collectNotebookPlan(staged);
}

// Every row of each claimed table becomes an event, or is left out with its reason. A link to a
// note v1 forgot has no row, so its erased event counts against no table.
function collectNotebookAccounts(plan: NotebookPlan): Record<string, TableAccount> {
  return {
    notebook_notes: toRowsAccount(plan.notes.length, sumExcluded(plan, 'notebook_notes')),
    notebook_versions: toRowsAccount(
      plan.notes.reduce((sum, note) => sum + note.versions.length, 0),
      sumExcluded(plan, 'notebook_versions'),
    ),
    notebook_links: toRowsAccount(
      plan.links.filter((link) => !link.isForgotten).length,
      sumExcluded(plan, 'notebook_links'),
    ),
  };
}

function toRowsAccount(imported: number, skipped = 0): TableAccount {
  return { kind: 'rows', imported, skipped, pending: 0, unrepresentable: 0 };
}

function sumExcluded(plan: NotebookPlan, table: string): number {
  return plan.excluded
    .filter((entry) => entry.table === table)
    .reduce((sum, entry) => sum + entry.rows, 0);
}

// When the history import erased a v1 record, the notebook event copied from it is erased at the
// same time. The erase times are read before the write, so the write opens nothing.
async function readIdentity(
  plan: NotebookPlan,
  target: StagedStore,
  newID: () => string,
): Promise<EventIdentity> {
  const sequences = [
    ...plan.notes.flatMap((note) => note.versions.map((version) => version.sequence)),
    ...plan.links.flatMap((link) => (link.sequence === null ? [] : [link.sequence])),
  ];

  const erasedAt = await target.read(async (tx, log) => {
    const times = new Map<number, number | null>();

    for (const sequence of sequences) {
      const event = await log.readEnvelope(tx, target.eventIDOf(sequence));

      const erasedAtMs = event?.payload.kind === 'erased' ? event.payload.erasedAtMs : null;

      times.set(sequence, erasedAtMs);
    }

    return times;
  });

  return {
    actors: target.actors,
    eventIDOf: (sequence) => target.eventIDOf(sequence),
    erasedAtOf: (sequence) => erasedAt.get(sequence) ?? null,
    newID,
  };
}

async function readMismatches(source: V1Source, target: StagedStore): Promise<readonly Mismatch[]> {
  const plan = await readStagedPlan(source, target);

  if (plan.refusals.length > 0) {
    return plan.refusals.map((refusal) => ({ what: refusal.code, detail: refusal.detail }));
  }

  const identity = await readIdentity(plan, target, () => 'verify');

  const expected = buildNotebookEvents(plan, identity);
  const noteIDs = [...new Set(expected.map((record) => record.subject.id))];

  const read = await target.read(async (tx, log) => ({
    staged: await readStagedNotes(tx, log, noteIDs),
    unerased: await readUnerased(tx, log, plan.historyToErase, target),
  }));

  return [
    ...collectNotebookMismatches(expected, read.staged),
    ...read.unerased.map((sequence) => ({
      what: 'link-history-kept',
      detail: `v1 record ${sequence}, the reason of a link to a forgotten note, is still readable in the staged history`,
    })),
  ];
}

async function readStagedNotes(
  tx: ReadTransaction,
  log: EventLog,
  noteIDs: readonly string[],
): Promise<Map<string, StagedNoteEvent[]>> {
  const staged = new Map<string, StagedNoteEvent[]>();

  for (const noteID of noteIDs) {
    const events = await log.read(tx, {
      subject: { type: NOTE_SUBJECT_TYPE, id: noteID },
      limit: 10_000,
    });

    const found: StagedNoteEvent[] = [];

    for (const event of events.filter((candidate) => candidate.kind.startsWith('notebook.'))) {
      const payload = await log.readPayload(tx, event.eventID);

      found.push({
        kind: event.kind,
        atMs: event.atMs,
        actorID: event.actorID,
        origin: event.origin,
        shortID: event.shortID,
        references: event.references,
        clear: event.clear,
        payload: payload.kind === 'present' ? payload.payload : null,
      });
    }

    staged.set(noteID, found);
  }

  return staged;
}

async function readUnerased(
  tx: ReadTransaction,
  log: EventLog,
  sequences: readonly number[],
  target: StagedStore,
): Promise<number[]> {
  const unerased: number[] = [];

  for (const sequence of sequences) {
    const payload = await log.readPayload(tx, target.eventIDOf(sequence));

    if (payload.kind !== 'erased') {
      unerased.push(sequence);
    }
  }

  return unerased;
}
