import type { NoteContent } from '@heynixie/notebook';
import type {
  Excluded,
  ImportedLink,
  ImportedLinkTarget,
  ImportedNote,
  ImportedRetirement,
  ImportedVersion,
  NotebookPlan,
  Refusal,
  V1LinkRow,
  V1NoteRow,
  V1NotebookRecord,
  V1NotebookSource,
} from './types';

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

  for (const note of source.notes) {
    const planned = collectNote(note, source, records);

    if (planned.kind === 'refused') {
      refusals.push(planned.refusal);

      for (const record of source.records) {
        const payload = parsePayload(record);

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

  const links = collectLinks(source, records, forgottenIDs);

  refusals.push(...links.refusals);

  // A links row is kept, refused or left out, so its record is accounted for either way.
  for (const sequence of [
    ...links.links.map((link) => link.sequence),
    ...source.links.map((row) => row.reason_seq),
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
    readMarksDropped: source.notes.filter(
      (note) => note.read_at !== null || note.owner_opened_at !== null,
    ).length,
  };
}

type PlannedNote =
  | { readonly kind: 'planned'; readonly note: ImportedNote; readonly explained: number[] }
  | { readonly kind: 'refused'; readonly refusal: Refusal };

function collectNote(
  note: V1NoteRow,
  source: V1NotebookSource,
  records: ReadonlyMap<number, V1NotebookRecord>,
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
    const payload = parsePayload(record);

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
    note: { noteID: note.note_id, shortID: note.short_id, isForgotten, versions, retirement },
    explained: [
      ...versions.map((version) => version.sequence),
      ...(retirement === null ? [] : [retirement.sequence]),
    ],
  };
}

function parsePayload(record: V1NotebookRecord | undefined): Record<string, unknown> | undefined {
  if (record === undefined) {
    return undefined;
  }

  const parsed: unknown = JSON.parse(record.payload);

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return undefined;
  }

  return Object.fromEntries(Object.entries(parsed));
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

  const record = [...records.values()].find(
    (candidate) =>
      candidate.kind === 'notebook.note_retired' &&
      parsePayload(candidate)?.['note'] === note.note_id,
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

interface CollectedLinks {
  readonly links: ImportedLink[];
  readonly refusals: Refusal[];
  readonly excluded: Excluded[];
}

const LINK_TYPES: ReadonlySet<string> = new Set([
  'related',
  'cites',
  'part-of',
  'supersedes',
  'disputes',
]);

// A kept link comes from a notebook_links row. A notebook.linked record with no row is a link whose
// note was forgotten, and becomes an erased event; any other is unexplained.
function collectLinks(
  source: V1NotebookSource,
  records: ReadonlyMap<number, V1NotebookRecord>,
  forgottenIDs: ReadonlySet<string>,
): CollectedLinks {
  const links: ImportedLink[] = [];
  const refusals: Refusal[] = [];

  const noteIDs = new Set(source.notes.map((note) => note.note_id));

  let excludedRows = 0;

  for (const row of source.links) {
    const label = `v1 link from ${row.from_note_id} to ${row.target_kind} ${row.target_id}`;

    if (row.target_kind === 'memory' || row.target_kind === 'moment') {
      excludedRows += 1;
      continue;
    }

    const kept = pickKeptLink(row, { source, records, noteIDs, forgottenIDs });

    if (kept.kind === 'refused') {
      refusals.push({ code: kept.code, detail: `${label} ${kept.detail}` });
    } else {
      links.push(kept.link);
    }
  }

  const keptSequences = new Set(links.map((link) => link.sequence));

  for (const record of source.records) {
    const payload = parsePayload(record);
    const from = payload?.['from'];
    const to = parseRecordTarget(payload?.['to']);
    const type = payload?.['type'];

    if (
      record.kind !== 'notebook.linked' ||
      keptSequences.has(record.sequence) ||
      typeof from !== 'string' ||
      !forgottenIDs.has(from) ||
      to === undefined ||
      typeof type !== 'string' ||
      !LINK_TYPES.has(type) ||
      record.sealed.kind === 'open'
    ) {
      continue;
    }

    links.push({
      fromNoteID: from,
      to,
      type,
      sequence: record.sequence,
      atMs: record.recorded_at,
      isByOwner: record.content_source === 'owner',
      reason: null,
      isForgotten: true,
    });
  }

  const excluded =
    excludedRows === 0
      ? []
      : [
          {
            table: 'notebook_links',
            rows: excludedRows,
            reason: 'links to v1 memories and moments, which this release does not import',
          },
        ];

  return {
    links: links.toSorted((left, right) => left.atMs - right.atMs),
    refusals,
    excluded,
  };
}

interface LinkContext {
  readonly source: V1NotebookSource;
  readonly records: ReadonlyMap<number, V1NotebookRecord>;
  readonly noteIDs: ReadonlySet<string>;
  readonly forgottenIDs: ReadonlySet<string>;
}

type KeptLink =
  | { readonly kind: 'kept'; readonly link: ImportedLink }
  | { readonly kind: 'refused'; readonly code: string; readonly detail: string };

function pickKeptLink(row: V1LinkRow, context: LinkContext): KeptLink {
  if (row.from_item !== 0) {
    return {
      kind: 'refused',
      code: 'link-item-unsupported',
      detail: 'starts at an item inside the note, which this release cannot link from',
    };
  }

  if (!context.noteIDs.has(row.from_note_id) || context.forgottenIDs.has(row.from_note_id)) {
    return {
      kind: 'refused',
      code: 'link-note-missing',
      detail: 'starts at a note that is missing or forgotten in v1',
    };
  }

  const to = pickLinkTarget(row, context);

  if (to === undefined) {
    return {
      kind: 'refused',
      code: 'link-target-missing',
      detail: 'points at a note or record that is missing or forgotten in v1',
    };
  }

  if (!LINK_TYPES.has(row.type)) {
    return {
      kind: 'refused',
      code: 'link-type-unsupported',
      detail: `has the type ${row.type}, which this release does not know`,
    };
  }

  const record = row.reason_seq === null ? undefined : context.records.get(row.reason_seq);

  if (
    row.reason_seq !== null &&
    (record?.kind !== 'notebook.linked' || parsePayload(record)?.['from'] !== row.from_note_id)
  ) {
    return {
      kind: 'refused',
      code: 'link-record-mismatch',
      detail: `names record ${row.reason_seq}, which is not its notebook.linked record`,
    };
  }

  const reason = pickReason(record);

  if (reason === undefined) {
    return {
      kind: 'refused',
      code: 'link-reason-lost',
      detail: 'has a reason v1 can no longer read although the link is kept',
    };
  }

  return {
    kind: 'kept',
    link: {
      fromNoteID: row.from_note_id,
      to,
      type: row.type,
      sequence: record?.sequence ?? null,
      atMs: row.created_at,
      isByOwner: record?.content_source === 'owner',
      reason,
      isForgotten: false,
    },
  };
}

function pickLinkTarget(row: V1LinkRow, context: LinkContext): ImportedLinkTarget | undefined {
  if (row.target_kind === 'note') {
    return context.noteIDs.has(row.target_id) && !context.forgottenIDs.has(row.target_id)
      ? { kind: 'note', noteID: row.target_id }
      : undefined;
  }

  const sequence = Number(row.target_id);

  if (
    row.target_kind !== 'event' ||
    !/^[1-9][0-9]*$/u.test(row.target_id) ||
    sequence > context.source.headSequence
  ) {
    return undefined;
  }

  return { kind: 'event', sequence };
}

// undefined when the record sealed a reason that can no longer be read.
function pickReason(record: V1NotebookRecord | undefined): string | null | undefined {
  if (
    record === undefined ||
    record.sealed.kind === 'unsealed' ||
    record.sealed.kind === 'unchecked'
  ) {
    return null;
  }

  if (record.sealed.kind !== 'open') {
    return undefined;
  }

  const fields: unknown = record.sealed.fields;

  const reason =
    typeof fields === 'object' && fields !== null && 'reason' in fields ? fields.reason : null;

  return typeof reason === 'string' && reason.trim() !== '' ? reason : null;
}

function parseRecordTarget(value: unknown): ImportedLinkTarget | undefined {
  if (typeof value !== 'object' || value === null) {
    return undefined;
  }

  if ('note' in value && typeof value.note === 'string') {
    return { kind: 'note', noteID: value.note };
  }

  if ('event' in value && typeof value.event === 'string' && /^[1-9][0-9]*$/u.test(value.event)) {
    return { kind: 'event', sequence: Number(value.event) };
  }

  return undefined;
}
