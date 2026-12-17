import type { JsonObject, Ref } from '@heynixie/core';
import { isRecord } from '@zgeoff/std';
import { LINK_TYPES, MAX_BODY_LENGTH, MAX_PAGE_SIZE, NOTE_SUBJECT_TYPE } from '../constants.ts';

// A tool the model loop offers, which it answers by calling the named operation with the model's
// input as it is.
export interface NotebookToolSpec {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: JsonObject;
  readonly operation: string;

  // The notes whose words a done result holds, so forgetting one erases the transcript's copy.
  readonly sources?: (value: unknown) => readonly Ref[];

  // True when the call holds a private note's words. An edit never says whether its note is
  // private, so it counts unless it makes the note public; a link's reason may cite a private note,
  // so every link and every read of a linked note counts.
  readonly isPrivate?: (input: JsonObject, value: unknown) => boolean;
}

const noteID = {
  type: 'string',
  description: 'The note ID that notebook_write, notebook_list or notebook_find returned.',
} as const;

const tags = {
  type: 'array',
  items: { type: 'string' },
  description: 'Words that group the note, such as ["research"], up to 20.',
} as const;

const page = {
  include: {
    type: 'string',
    enum: ['current', 'all'],
    description: 'current (the default) for active notes, or all for retired notes too.',
  },
  limit: {
    type: 'integer',
    minimum: 1,
    maximum: MAX_PAGE_SIZE,
    description: 'The most notes to return. Leave it out for every note.',
  },
  after: {
    type: 'object',
    additionalProperties: false,
    properties: { editedAtMs: { type: 'integer' }, noteID: { type: 'string' } },
    required: ['editedAtMs', 'noteID'],
    description:
      'The editedAtMs and noteID of the last note of the page before, for the next page.',
  },
} as const;

// The notebook tools a model may call. The notebook is the assistant's, so it may forget a note.
export const NOTEBOOK_TOOL_SPECS: readonly NotebookToolSpec[] = [
  {
    name: 'notebook_write',
    operation: 'notebook.write',
    isPrivate: (input) => input['isPrivate'] === true,
    sources: (value) => collectWrittenSources(value),
    description:
      'Writes a new note and returns its ID. You see a note only when you open it with ' +
      'notebook_read or find it with notebook_find, so give it a descriptive title and tags. ' +
      'Use notebook_link to connect related notes.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        title: {
          type: 'string',
          description: 'A few words that name the note, up to 200 characters.',
        },
        body: {
          type: 'string',
          description: `The text of the note, in markdown, up to ${MAX_BODY_LENGTH.toLocaleString('en')} characters.`,
        },
        tags,
        isPrivate: {
          type: 'boolean',
          description:
            'true keeps the note to you: the owner sees it as missing. Leave it out for a note the owner can read.',
        },
      },
      required: ['title', 'body'],
    },
  },
  {
    name: 'notebook_edit',
    operation: 'notebook.edit',
    isPrivate: (input) => input['isPrivate'] !== false,
    sources: (value) => collectWrittenSources(value),
    description:
      'Edits a note as a new version, and keeps every older version, which the owner can read. ' +
      'Use it to correct, extend or retitle a note you read. Pass the ' +
      'version you read, so an edit never overwrites a version you have not seen: an edit ' +
      'from an older version comes back stale with the current version, and changes nothing. ' +
      'A retired note cannot be edited.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        noteID,
        version: {
          type: 'integer',
          minimum: 1,
          description: 'The version you read with notebook_read, such as 3.',
        },
        title: { type: 'string', description: 'A new title. Leave it out to keep the title.' },
        body: {
          type: 'string',
          description: 'A whole new body, in markdown. Leave it out to keep the body.',
        },
        tags: { ...tags, description: 'Tags that replace all the tags, or [] to clear them.' },
        isPrivate: {
          type: 'boolean',
          description: 'true keeps the note to you; false lets the owner read it.',
        },
      },
      required: ['noteID'],
    },
  },
  {
    name: 'notebook_read',
    operation: 'notebook.read',
    isPrivate: (_input, value) => isPrivateRead(value),
    sources: (value) => collectReadSources(value),
    description:
      'Opens a note from your notebook. It returns the title, tags, body and version, with the ' +
      'links to and from the note. Use it before you edit a note, because notebook_edit needs ' +
      'the version you read.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: { noteID },
      required: ['noteID'],
    },
  },
  {
    name: 'notebook_find',
    operation: 'notebook.find',
    isPrivate: (_input, value) => hasPrivateSummary(value),
    sources: (value) => collectSummarySources(value),
    description:
      'Finds notes whose title, body or tags hold the text, in any case, and returns each with ' +
      'its ID, title, tags and version, the most recently edited first. Use it to find a note ' +
      'before you read or edit it, and before you write one that may exist. To list notes ' +
      'without a search, use notebook_list.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        text: {
          type: 'string',
          description: 'The words to look for, such as "flat deposit", up to 200 characters.',
        },
        tag: { type: 'string', description: 'One tag a note must hold, such as "research".' },
        ...page,
      },
    },
  },
  {
    name: 'notebook_list',
    operation: 'notebook.list',
    isPrivate: (_input, value) => hasPrivateSummary(value),
    sources: (value) => collectSummarySources(value),
    description:
      'Lists your notes, the most recently edited first, each with its ID, title, tags and ' +
      'version. Use it to see what the notebook holds. To search, use notebook_find.',
    inputSchema: { type: 'object', additionalProperties: false, properties: { ...page } },
  },
  {
    name: 'notebook_link',
    operation: 'notebook.link',
    isPrivate: () => true,
    sources: (value) => collectLinkedSources(value),
    description:
      'Links a note to another note or to an event, and returns linked. Use it to record what ' +
      'a note rests on, replaces or disputes. An ID in the text makes no link. Linking the same ' +
      'two ends with the same type again returns already-linked.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        fromNoteID: { ...noteID, description: 'The note the link starts from.' },
        to: {
          type: 'object',
          additionalProperties: false,
          description:
            'What the note links to: { "kind": "note", "noteID": ... } or { "kind": "event", "eventID": ... }.',
          properties: {
            kind: { type: 'string', enum: ['note', 'event'] },
            noteID: { type: 'string' },
            eventID: { type: 'string' },
          },
          required: ['kind'],
        },
        type: {
          type: 'string',
          enum: [...LINK_TYPES],
          description: 'How the note relates to what it links to.',
        },
        reason: {
          type: 'string',
          description:
            'Why the note relates, one line of up to 500 characters, such as "same landlord". Leave it out for no reason.',
        },
      },
      required: ['fromNoteID', 'to', 'type'],
    },
  },
  {
    name: 'notebook_retire',
    operation: 'notebook.retire',
    sources: () => [],
    description:
      'Retires a note you are done with but want to keep, so notebook_list and notebook_find ' +
      'leave it out unless asked for all. Use it for a note that no longer needs your attention, ' +
      'such as finished research. A retired note keeps every version and link, and you can still ' +
      'read it, but not edit it.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: { noteID },
      required: ['noteID'],
    },
  },
  {
    name: 'notebook_forget',
    operation: 'notebook.forget',
    sources: () => [],
    description:
      'Forgets one of your notes for good, with every version and every link from it. Use it ' +
      'for a note you no longer need. To keep a note out of the way, use notebook_retire. Give ' +
      'the version you read, so you never erase a version you have not seen: a forget from an ' +
      'older version comes back stale and erases nothing. The note is erased at once, and it ' +
      'cannot be undone.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        noteID,
        version: {
          type: 'integer',
          minimum: 1,
          description: 'The version you read with notebook_read, such as 3.',
        },
      },
      required: ['noteID', 'version'],
    },
  },
];

function collectWrittenSources(value: unknown): readonly Ref[] {
  return isRecord(value) && typeof value['noteID'] === 'string' ? [toNoteRef(value['noteID'])] : [];
}

function toNoteRef(id: string): Ref {
  return { type: NOTE_SUBJECT_TYPE, id };
}

// A read is private when its note is, and when the note has any link: a link's reason may cite a
// private note, and the read never says which linked note is private.
function isPrivateRead(value: unknown): boolean {
  const note = isRecord(value) ? value['note'] : undefined;

  if (!isRecord(note)) {
    return false;
  }

  return (
    note['isPrivate'] === true ||
    pickRecords(note['links']).length > 0 ||
    pickRecords(note['linkedFrom']).length > 0
  );
}

function pickRecords(value: unknown): readonly Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter((item: unknown) => isRecord(item)) : [];
}

// The note read, and the other note of each of its links, whose forgetting erases that link's reason.
function collectReadSources(value: unknown): readonly Ref[] {
  const note = isRecord(value) ? value['note'] : undefined;

  if (!isRecord(note)) {
    return [];
  }

  const noteIDs = [
    note['noteID'],
    ...pickRecords(note['links']).map((link) => link['toNoteID']),
    ...pickRecords(note['linkedFrom']).map((link) => link['fromNoteID']),
  ].filter((id) => typeof id === 'string');

  return [...new Set(noteIDs)].map((id) => toNoteRef(id));
}

function hasPrivateSummary(value: unknown): boolean {
  return (
    Array.isArray(value) &&
    value.some((summary: unknown) => isRecord(summary) && summary['isPrivate'] === true)
  );
}

function collectSummarySources(value: unknown): readonly Ref[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.flatMap((summary: unknown) =>
    isRecord(summary) && typeof summary['noteID'] === 'string'
      ? [toNoteRef(summary['noteID'])]
      : [],
  );
}

// The notes a link joins, or would have joined, so forgetting either erases its reason.
function collectLinkedSources(value: unknown): readonly Ref[] {
  const noteIDs = isRecord(value) && Array.isArray(value['noteIDs']) ? value['noteIDs'] : [];

  return noteIDs.filter((id: unknown) => typeof id === 'string').map((id: string) => toNoteRef(id));
}
