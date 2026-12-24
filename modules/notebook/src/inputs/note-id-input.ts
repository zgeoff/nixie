import { field } from '@heynixie/kernel';
import { z } from 'zod';
import {
  LINK_TYPES,
  MAX_BODY_LENGTH,
  MAX_PAGE_SIZE,
  MAX_REASON_LENGTH,
  MAX_TAG_LENGTH,
  NOTE_SUBJECT_TYPE,
} from '../constants.ts';

// Each field's description is the one the model reads in the tool, word for word, and each error
// tells the caller how to fix the field.
const noteID = buildNoteIDField(
  'set noteID to the ID that notebook_write, notebook_list or notebook_find returned',
).meta({
  description: "The note's ID, as notebook_write, notebook_list or notebook_find gives it.",
});

const TAG_ISSUE = `make each tag a word of 1 to ${MAX_TAG_LENGTH} characters`;
const tagList = z.array(z.string({ error: TAG_ISSUE }), { error: 'set tags to a list of words' });
const title = z.string({ error: 'set title to a few words that name the note' });
const bodyText = z.string({ error: 'set body to the text of the note' });
const privacy = z.boolean({ error: 'set isPrivate to true or false' });
const LIMIT_ISSUE = `set limit to a whole number from 1 to ${MAX_PAGE_SIZE}`;
const PAGE_FIELDS = 'include, limit and after';
const CURSOR_ISSUE = 'set after to the editedAtMs and noteID of the last note on the page before';

const pageCursor = z.strictObject(
  { editedAtMs: field.time(), noteID: buildNoteIDField(CURSOR_ISSUE) },
  { error: CURSOR_ISSUE },
);

const page = {
  include: z
    .enum(['current', 'all'], { error: "set include to 'current' or 'all'" })
    .optional()
    .meta({
      description: 'current (the default) for active notes, or all for retired notes too.',
    }),
  limit: z
    .int({ error: LIMIT_ISSUE })
    .min(1, { error: LIMIT_ISSUE })
    .max(MAX_PAGE_SIZE, { error: LIMIT_ISSUE })
    .optional()
    .meta({ description: 'The most notes to return, up to 200. Leave it out for every note.' }),
  after: pageCursor.optional().meta({
    description:
      'The editedAt and noteID of the last note on the page before. Leave it out for the first page.',
  }),
};

export const noteIDInput = z.strictObject(
  { noteID },
  { error: buildObjectIssue('send an object with noteID', 'send only noteID') },
);

export const writeNoteInput = z.strictObject(
  {
    title: title.meta({ description: 'A few words that name the note, up to 200 characters.' }),
    body: bodyText.meta({
      description: `The text, in markdown, up to ${MAX_BODY_LENGTH.toLocaleString('en')} characters. Split a longer text into notes linked part-of.`,
    }),
    tags: tagList
      .optional()
      .meta({ description: 'Words that group the note, such as ["research"], up to 20.' }),
    isPrivate: privacy.optional().meta({
      description:
        'true keeps the note to you: {{ owner.name }} sees it as missing. Leave it out for a note {{ owner.name }} can read.',
    }),
  },
  {
    error: buildObjectIssue(
      'send an object with title and body',
      'write takes only title, body, tags and isPrivate',
    ),
  },
);

export const editNoteInput = z.strictObject(
  {
    noteID,
    version: buildVersionField(
      'set version to the version you read, from notebook_read or notebook_versions',
      'The version you read with notebook_read, such as 3. When the note has changed since, the edit comes back stale with the current version, and changes nothing. Always pass it: without it, the edit applies to whatever version stands when you call.',
    ).optional(),
    title: title.optional().meta({ description: 'A new title.' }),
    body: bodyText.optional().meta({
      description: `A whole new body, in markdown, up to ${MAX_BODY_LENGTH.toLocaleString('en')} characters. To add to the note, send the old text with yours.`,
    }),
    tags: tagList
      .optional()
      .meta({ description: 'Tags that replace all the old ones, or [] to clear them.' }),
    isPrivate: privacy
      .optional()
      .meta({ description: 'true keeps the note to you; false lets {{ owner.name }} read it.' }),
  },
  {
    error: buildObjectIssue(
      'send an object with noteID and the fields to change',
      'edit takes only noteID, version, title, body, tags and isPrivate',
    ),
  },
);

export const forgetNoteInput = z.strictObject(
  {
    noteID,
    version: buildVersionField(
      'set version to the version notebook_read returned',
      'The version you read with notebook_read, such as 3. When the note has changed since, the call comes back stale and erases nothing.',
    ),
  },
  {
    error: buildObjectIssue(
      'send an object with noteID and the version you read',
      'send only noteID and version',
    ),
  },
);

export const listNotesInput = z.strictObject(
  { ...page },
  {
    error: buildObjectIssue(
      'send an object, empty or with include, limit or after',
      `list takes only ${PAGE_FIELDS}`,
    ),
  },
);

export const findNotesInput = z.strictObject(
  {
    text: z.string({ error: 'set text to 1 to 200 characters to look for' }).optional().meta({
      description:
        'The exact text to look for, in any case, up to 200 characters, such as "flat deposit". Give text, tag or both.',
    }),
    tag: z
      .string({ error: 'set tag to one tag to look for' })
      .optional()
      .meta({ description: 'One tag a note must hold, such as "research".' }),
    ...page,
  },
  {
    error: buildObjectIssue(
      'send an object with text, tag or both',
      `find takes only text, tag, ${PAGE_FIELDS}`,
    ),
  },
);

const TARGET_ISSUE = "set to to { kind: 'note', noteID } or { kind: 'event', eventID }";

const linkTarget = z.strictObject(
  {
    kind: z.enum(['note', 'event'], { error: TARGET_ISSUE }).meta({
      description: 'What it links to: another note, or one event, such as one version of a note.',
    }),
    noteID: buildNoteIDField(TARGET_ISSUE)
      .optional()
      .meta({ description: 'The ID of the note to link to. Give it with the kind note.' }),
    eventID: z.string({ error: TARGET_ISSUE }).optional().meta({
      description:
        'The ID of the event to link to, such as an eventID that notebook_versions shows. Give it with the kind event.',
    }),
  },
  { error: TARGET_ISSUE },
);

export const linkNotesInput = z.strictObject(
  {
    fromNoteID: buildNoteIDField(
      'set fromNoteID to the ID that notebook_write, notebook_list or notebook_find returned',
    ).meta({ description: 'The note the link starts from.' }),
    to: linkTarget.meta({
      description: 'What the note links to, such as { "kind": "note", "noteID": "nte_3k9a" }.',
    }),
    type: z.enum(LINK_TYPES, { error: `set type to one of ${LINK_TYPES.join(', ')}` }).meta({
      description:
        'How the note relates to the other: supersedes replaces it; disputes argues with it, and both stand; part-of belongs to it, as part of a longer note; cites rests on it; related is anything else, so give a reason.',
    }),
    reason: z
      .string({ error: `set reason to 1 to ${MAX_REASON_LENGTH} characters, or leave it out` })
      .optional()
      .meta({
        description: 'Why the note relates, up to 500 characters, such as "same landlord".',
      }),
  },
  {
    error: buildObjectIssue(
      'send an object with fromNoteID, to and type',
      'link takes only fromNoteID, to, type and reason',
    ),
  },
);

export type WriteNoteInput = z.infer<typeof writeNoteInput>;

export type EditNoteInput = z.infer<typeof editNoteInput>;

export type NoteIDInput = z.infer<typeof noteIDInput>;

export type ForgetNoteInput = z.infer<typeof forgetNoteInput>;

export type FindNotesInput = z.infer<typeof findNotesInput>;

export type LinkNotesInput = z.infer<typeof linkNotesInput>;

// A note ID, trimmed, with the refusal the field's tool gives. It carries the same field mark as the
// kernel's ID field, which takes no refusal of its own, so a surface reads it as a note's ID.
function buildNoteIDField(issue: string) {
  return z
    .string({ error: issue })
    .trim()
    .refine((value) => value !== '', { error: issue })
    .meta({ field: 'id', subjectType: NOTE_SUBJECT_TYPE })
    .brand<typeof NOTE_SUBJECT_TYPE>();
}

// The refusal for an input that is no object, or that holds a field the tool does not take.
function buildObjectIssue(shape: string, fields: string) {
  return (issue: z.core.$ZodRawIssue) =>
    issue.code === 'unrecognized_keys' ? `remove ${issue.keys[0] ?? ''}; ${fields}` : shape;
}

// The edit and forget refusals word a bad version differently, so each builds its own field.
function buildVersionField(issue: string, description: string) {
  return z.int({ error: issue }).min(1, { error: issue }).meta({ description });
}
