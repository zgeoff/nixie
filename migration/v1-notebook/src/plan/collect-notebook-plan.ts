import { MAX_BODY_LENGTH, MAX_TAGS, MAX_TAG_LENGTH, MAX_TITLE_LENGTH } from '@heynixie/notebook';
import type { NoteContent } from '@heynixie/notebook';
import type {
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

// Decides what each v1 note and link becomes, or why the import must refuse. Every notebook record
// must be explained by a note version, a retirement or a link, so nothing is dropped silently.
export function collectNotebookPlan(source: V1NotebookSource): NotebookPlan {
  const records = new Map(source.records.map((record) => [record.sequence, record]));
  const explained = new Set<number>();

  const refusals: Refusal[] = [];
  const notes: ImportedNote[] = [];

  const forgottenIDs = new Set(
    source.notes.filter((note) => note.state === 'forgotten').map((note) => note.note_id),
  );

  refusals.push(...collectIDCollisions(source));

  const links = collectNotebookLinks(source, records, forgottenIDs);

  for (const note of source.notes) {
    const planned = collectNote(note, source, records, links.excludedByNote.get(note.note_id));

    if (planned.kind === 'refused') {
      refusals.push(planned.refusal);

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

  return {
    notes,
    links: links.links,
    refusals,
    excluded: links.excluded,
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

type PlannedNote =
  | { readonly kind: 'planned'; readonly note: ImportedNote; readonly explained: number[] }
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

    versions.push({
      version: row.version,
      sequence: record.sequence,
      atMs: record.recorded_at,
      isByOwner: record.content_source === 'owner',
      isPrivate: payload['isPrivate'],
      content: content.content,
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

  return {
    kind: 'planned',
    note: {
      noteID: note.note_id,
      shortID: note.short_id,
      isForgotten,
      versions,
      retirement,
      excludedLinkSequences,
    },
    explained: [
      ...versions.map((version) => version.sequence),
      ...(retirement === null ? [] : [retirement.sequence]),
    ],
  };
}

type PickedContent =
  | { readonly kind: 'picked'; readonly content: NoteContent | null }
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
    return sealed.kind === 'forgotten'
      ? { kind: 'picked', content: null }
      : {
          kind: 'refused',
          code: 'note-forget-incomplete',
          detail:
            'still has readable text although v1 forgot the note; start v1 to finish the forget, stop it and import again',
        };
  }

  if (sealed.kind !== 'open') {
    return {
      kind: 'refused',
      code: 'note-version-lost',
      detail: `has no readable text (${sealed.kind}) although the note is kept; restore the v1 key store, stop v1 and import again`,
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
