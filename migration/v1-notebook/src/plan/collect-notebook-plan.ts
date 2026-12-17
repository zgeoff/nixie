import { MAX_BODY_LENGTH, MAX_TAGS, MAX_TAG_LENGTH, MAX_TITLE_LENGTH } from '@heynixie/notebook';
import type { NoteContent } from '@heynixie/notebook';
import type {
  Excluded,
  ImportedLink,
  ImportedNote,
  ImportedRetirement,
  ImportedVersion,
  NotebookPlan,
  Refusal,
  V1NoteRow,
  V1NotebookRecord,
  V1NotebookSource,
} from '../types';
import { collectNotebookLinks } from './collect-notebook-links';
import { collectSkippedRecords } from './collect-skipped-records';
import { parseRecordPayload } from './parse-record-payload';

// A kept note whose newest text v1 lost with its key. It is left out with its links, so no older
// text stands in for the lost one.
interface SkippedNote {
  readonly kind: 'skipped';
  readonly noteID: string;
  readonly shortID: string;
  readonly versions: number;
}

// Decides what each v1 note and link becomes, or why the import must refuse. Every notebook record
// must be explained by a note version, a retirement or a link, so nothing is dropped silently.
export function collectNotebookPlan(source: V1NotebookSource): NotebookPlan {
  const records = new Map(source.records.map((record) => [record.sequence, record]));
  const explained = new Set<number>();

  const refusals: Refusal[] = [];
  const notes: ImportedNote[] = [];
  const skippedNotes: SkippedNote[] = [];

  const forgottenIDs = new Set(
    source.notes.filter((note) => note.state === 'forgotten').map((note) => note.note_id),
  );

  refusals.push(...collectIDCollisions(source), ...collectOrphanVersions(source));

  const links = collectNotebookLinks(source, records, forgottenIDs);

  for (const note of source.notes) {
    const planned = collectNote(note, source, records, links.excludedByNote.get(note.note_id));

    if (planned.kind === 'refused' || planned.kind === 'skipped') {
      if (planned.kind === 'refused') {
        refusals.push(planned.refusal);
      } else {
        skippedNotes.push(planned);
      }

      for (const record of source.records) {
        const payload = parseRecordPayload(record);

        if (payload?.['note'] === note.note_id || payload?.['from'] === note.note_id) {
          explained.add(record.sequence);
        }
      }

      continue;
    }

    for (const sequence of planned.explained) {
      explained.add(sequence);
    }

    notes.push(planned.note);
  }

  refusals.push(...links.refusals);

  const skipped = collectSkippedRecords(source, forgottenIDs);

  // A links row is kept, refused or left out, so its record is accounted for either way.
  for (const sequence of [
    ...links.links.map((link) => link.sequence),
    ...source.links.map((row) => row.reason_seq),
    ...links.explained,
    ...skipped.explained,
  ]) {
    if (sequence !== null) {
      explained.add(sequence);
    }
  }

  const unexplained = source.records.filter((record) => !explained.has(record.sequence));

  if (unexplained.length > 0) {
    refusals.push({
      code: 'notebook-record-unexplained',
      detail: `v1 notebook records ${unexplained.map((record) => `${record.sequence} (${record.kind})`).join(', ')} belong to no note version, retirement or link this release can import; restore v1, check the notebook there, stop it and import again`,
    });
  }

  const skippedIDs = new Set(skippedNotes.map((note) => note.noteID));

  const isOfSkipped = (link: ImportedLink) =>
    skippedIDs.has(link.fromNoteID) || (link.to.noteID !== null && skippedIDs.has(link.to.noteID));

  return {
    notes,
    links: links.links.filter((link) => !isOfSkipped(link)),
    refusals,
    excluded: [
      ...links.excluded,
      ...collectSkippedVersions(notes),
      ...collectSkippedNotes(skippedNotes, links.links.filter(isOfSkipped)),
    ],
    readMarksDropped:
      source.notes.filter((note) => note.read_at !== null || note.owner_opened_at !== null).length +
      skipped.readMarks,
    historyToErase: links.historyToErase,
  };
}

// A note whose ID is another note's short ID would hide that note from every lookup by short ID.
function collectIDCollisions(source: V1NotebookSource): Refusal[] {
  const shortIDOwners = new Map(source.notes.map((note) => [note.short_id, note.note_id]));

  return source.notes.flatMap((note) => {
    const shadowed = shortIDOwners.get(note.note_id);

    return shadowed === undefined || shadowed === note.note_id
      ? []
      : [
          {
            code: 'note-id-collision',
            detail: `v1 note ${note.note_id} has the ID that v1 note ${shadowed} uses as its short ID, so one would hide the other; rename one in v1, stop v1 and import again`,
          },
        ];
  });
}

// A versions row of no note would be left out with nothing to say so.
function collectOrphanVersions(source: V1NotebookSource): Refusal[] {
  const noteIDs = new Set(source.notes.map((note) => note.note_id));

  return source.versions
    .filter((version) => !noteIDs.has(version.note_id))
    .map((version) => ({
      code: 'note-versions-broken',
      detail: `v1 notebook version ${version.version} names note ${version.note_id}, which v1 does not hold; the v1 notebook tables disagree with its history`,
    }));
}

type PlannedNote =
  | { readonly kind: 'planned'; readonly note: ImportedNote; readonly explained: number[] }
  | SkippedNote
  | { readonly kind: 'refused'; readonly refusal: Refusal };

function collectNote(
  note: V1NoteRow,
  source: V1NotebookSource,
  records: ReadonlyMap<number, V1NotebookRecord>,
  excludedLinkSequences: readonly number[] = [],
): PlannedNote {
  const label = `v1 note ${note.short_id} (${note.note_id})`;

  const refuse = (code: string, detail: string): PlannedNote => ({
    kind: 'refused',
    refusal: { code, detail: `${label} ${detail}` },
  });

  if (note.state === 'forgetting') {
    return refuse(
      'note-forget-open',
      'is still being forgotten; start v1 so it finishes the forget, stop it and import again',
    );
  }

  if (note.state !== 'active' && note.state !== 'forgotten') {
    return refuse(
      'note-state-unsupported',
      `has the state ${note.state}, which this release does not know`,
    );
  }

  if (note.retire_at !== null) {
    return refuse(
      'note-retire-scheduled',
      'has a retirement scheduled for later, which this release cannot keep; retire it now in v1 or clear the schedule, stop v1 and import again',
    );
  }

  const isForgotten = note.state === 'forgotten';
  const versionRows = source.versions.filter((version) => version.note_id === note.note_id);
  const versions: ImportedVersion[] = [];
  let lastLostIndex = -1;

  for (const [index, row] of versionRows.entries()) {
    const record = records.get(row.seq);
    const expectedKind = row.version === 1 ? 'notebook.note_written' : 'notebook.note_edited';
    const payload = parseRecordPayload(record);

    if (
      row.version !== index + 1 ||
      record?.kind !== expectedKind ||
      payload?.['note'] !== note.note_id ||
      payload['version'] !== row.version ||
      typeof payload['isPrivate'] !== 'boolean'
    ) {
      return refuse(
        'note-versions-broken',
        `version ${row.version} does not match its v1 record ${row.seq}; the v1 notebook tables disagree with its history`,
      );
    }

    const content = pickContent(record, payload['isPrivate'], isForgotten);

    if (content.kind === 'refused') {
      return refuse(content.code, `version ${row.version} ${content.detail}`);
    }

    if (content.kind === 'lost') {
      lastLostIndex = index;
    }

    versions.push({
      version: row.version,
      sequence: record.sequence,
      atMs: record.recorded_at,
      isByOwner: record.content_source === 'owner',
      isPrivate: payload['isPrivate'],
      content: content.kind === 'lost' ? null : content.content,
    });
  }

  const last = versions.at(-1);

  if (last === undefined || last.version !== note.version || last.sequence !== note.text_seq) {
    return refuse(
      'note-versions-broken',
      `holds versions up to ${last?.version ?? 0} but v1 says it is at version ${note.version}`,
    );
  }

  if (!isForgotten && last.isPrivate !== (note.is_private === 1)) {
    return refuse(
      'note-privacy-mismatch',
      'is marked private differently from its latest version; the v1 notebook tables disagree with its history',
    );
  }

  const retirement = pickRetirement(note, records);

  if (retirement === undefined) {
    return refuse(
      'note-retire-unexplained',
      'is retired, but no v1 record says when or by whom; the v1 notebook tables disagree with its history',
    );
  }

  if (lastLostIndex === versions.length - 1) {
    return {
      kind: 'skipped',
      noteID: note.note_id,
      shortID: note.short_id,
      versions: versions.length,
    };
  }

  return {
    kind: 'planned',
    note: {
      noteID: note.note_id,
      shortID: note.short_id,
      isForgotten,
      versions: versions.slice(lastLostIndex + 1),
      retirement,
      excludedLinkSequences,
      skippedVersionSequences: versions
        .slice(0, lastLostIndex + 1)
        .map((version) => version.sequence),
    },
    explained: [
      ...versions.map((version) => version.sequence),
      ...(retirement === null ? [] : [retirement.sequence]),
    ],
  };
}

type PickedContent =
  | { readonly kind: 'picked'; readonly content: NoteContent | null }
  | { readonly kind: 'lost' }
  | { readonly kind: 'refused'; readonly code: string; readonly detail: string };

function pickContent(
  record: V1NotebookRecord,
  isPrivate: boolean,
  isForgotten: boolean,
): PickedContent {
  const sealed = record.sealed;

  if (sealed.kind === 'unchecked') {
    return { kind: 'picked', content: null };
  }

  if (isForgotten) {
    return sealed.kind === 'forgotten' || sealed.kind === 'lost' || sealed.kind === 'discarded'
      ? { kind: 'picked', content: null }
      : {
          kind: 'refused',
          code: 'note-forget-incomplete',
          detail:
            'still has readable text although v1 forgot the note; start v1 to finish the forget, stop it and import again',
        };
  }

  if (sealed.kind === 'lost') {
    return { kind: 'lost' };
  }

  if (sealed.kind === 'forgotten' || sealed.kind === 'discarded') {
    return {
      kind: 'refused',
      code: 'note-version-contradictory',
      detail: `has text v1's history says was ${sealed.kind} although the note is kept; the v1 store contradicts itself, so restore it from a backup or forget the note in v1, then stop v1 and import again`,
    };
  }

  if (sealed.kind !== 'open') {
    return {
      kind: 'refused',
      code: 'note-version-damaged',
      detail: 'has text that cannot be opened; restore the v1 key store, stop v1 and import again',
    };
  }

  const fields: unknown = sealed.fields;

  if (
    typeof fields !== 'object' ||
    fields === null ||
    !('title' in fields) ||
    !('body' in fields) ||
    !('tags' in fields) ||
    typeof fields.title !== 'string' ||
    fields.title.trim() === '' ||
    typeof fields.body !== 'string' ||
    !Array.isArray(fields.tags) ||
    !fields.tags.every((tag) => typeof tag === 'string' && tag !== '')
  ) {
    return {
      kind: 'refused',
      code: 'note-version-unreadable',
      detail: 'holds text that is not a title, a body and a list of tags',
    };
  }

  const tags = fields.tags.filter((tag) => typeof tag === 'string');

  if (
    fields.title.length > MAX_TITLE_LENGTH ||
    fields.body.length > MAX_BODY_LENGTH ||
    tags.length > MAX_TAGS ||
    tags.some((tag) => tag.length > MAX_TAG_LENGTH)
  ) {
    return {
      kind: 'refused',
      code: 'note-version-too-long',
      detail: `holds more than this release keeps: a title of ${MAX_TITLE_LENGTH} characters, a body of ${MAX_BODY_LENGTH}, and ${MAX_TAGS} tags of ${MAX_TAG_LENGTH}; shorten it in v1, stop v1 and import again`,
    };
  }

  return { kind: 'picked', content: { title: fields.title, body: fields.body, tags, isPrivate } };
}

// null when the note is not retired, undefined when it is but no record explains it.
function pickRetirement(
  note: V1NoteRow,
  records: ReadonlyMap<number, V1NotebookRecord>,
): ImportedRetirement | null | undefined {
  if (note.retired_at === null) {
    return null;
  }

  const record = [...records.values()].findLast(
    (candidate) =>
      candidate.kind === 'notebook.note_retired' &&
      parseRecordPayload(candidate)?.['note'] === note.note_id,
  );

  if (record === undefined) {
    return undefined;
  }

  return {
    sequence: record.sequence,
    atMs: note.retired_at,
    isByOwner: record.content_source === 'owner',
  };
}

// The versions up to a note's last lost version, which the import leaves out so the numbers of the
// versions after it hold. Each entry names where the stopped v1 source keeps them.
function collectSkippedVersions(notes: readonly ImportedNote[]): Excluded[] {
  return notes.flatMap((note) => {
    const skipped = note.skippedVersionSequences.length;

    return skipped === 0
      ? []
      : [
          {
            table: 'notebook_versions',
            rows: skipped,
            reason: `note ${note.noteID} lost the text of a version with its v1 key, so it starts at version ${skipped + 1}; versions 1 to ${skipped} stay in the stopped v1 source as its notebook_versions rows with note_id ${note.noteID}`,
          },
        ];
  });
}

// Each note left out because its newest text is lost, with the links from it or to it. Its readable
// versions stay in the imported history, and the stopped v1 source keeps its rows.
function collectSkippedNotes(
  notes: readonly SkippedNote[],
  links: readonly ImportedLink[],
): Excluded[] {
  const skippedIDs = new Set(notes.map((note) => note.noteID));

  return notes.flatMap((note) => {
    const label = `note ${note.shortID} (${note.noteID}) lost the text of its newest version with its v1 key, so it is left out`;

    const linkRows = links.filter(
      (link) =>
        !link.isForgotten &&
        (link.fromNoteID === note.noteID ||
          (!skippedIDs.has(link.fromNoteID) && link.to.noteID === note.noteID)),
    ).length;

    return [
      {
        table: 'notebook_notes',
        rows: 1,
        reason: `${label}; its readable versions stay in the imported history, and the stopped v1 source keeps its notebook_notes row`,
      },
      {
        table: 'notebook_versions',
        rows: note.versions,
        reason: `${label}, with all ${note.versions} of its versions; the stopped v1 source keeps them as its notebook_versions rows with note_id ${note.noteID}`,
      },
      ...(linkRows === 0
        ? []
        : [
            {
              table: 'notebook_links',
              rows: linkRows,
              reason: `${label}, with the links from it or to it; the stopped v1 source keeps them in notebook_links`,
            },
          ]),
    ];
  });
}
