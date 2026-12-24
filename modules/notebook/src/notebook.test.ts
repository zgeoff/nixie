import { expect, test } from 'bun:test';
import { startNotebookTestHost } from './test-utils/start-notebook-test-host.ts';

function setupTest() {
  return startNotebookTestHost({ startMs: Date.parse('2031-05-02T08:00:00.000Z') });
}

test.each([
  [
    'notebook.edit',
    { body: 'Changed.' },
    { isPrivate: true },
    'No note has that ID. Find it with notebook_find or notebook_list.',
  ],
  ['notebook.retire', {}, {}, 'There is no note with that ID.'],
  ['notebook.forget', { version: 1 }, {}, 'There is no note with that ID.'],
] as const)(
  'it answers %s on a private note to the owner as not found, and changes nothing',
  async (name, extra, recorded, sentence) => {
    const ctx = await setupTest();

    const written = await ctx.asAssistant('notebook.write', {
      title: 'Bank question',
      body: 'Ask about the old account.',
      tags: [],
      isPrivate: true,
    });

    const before = await ctx.readNotebookEvents();
    const result = await ctx.owner().actByName(name, { noteID: written.noteID, ...extra });
    const after = await ctx.readNotebookEvents();

    expect({ result, after }).toStrictEqual({
      result: {
        kind: 'refused',
        actionID: expect.any(String),
        refusal: { kind: 'not-found' },
        sentence,
        ...recorded,
      },
      after: before,
    });
  },
);

test('it keeps no note text, tag or link reason in the store files while every note stays readable', async () => {
  const ctx = await setupTest();

  const quince = await ctx.asAssistant('notebook.write', {
    title: 'Quince SYNTH-TITLE-4417',
    body: 'Simmer SYNTH-BODY-8821.',
    tags: ['synthtag-3307'],
    isPrivate: false,
  });

  await ctx.asAssistant('notebook.edit', {
    noteID: quince.noteID,
    body: 'Strain SYNTH-EDIT-5512.',
  });

  const pantry = await ctx.asAssistant('notebook.write', {
    title: 'Pantry',
    body: 'Shelf SYNTH-PRIVATE-7719.',
    tags: [],
    isPrivate: true,
  });

  await ctx.asAssistant('notebook.link', {
    fromNoteID: quince.noteID,
    to: { kind: 'note', noteID: pantry.noteID },
    type: 'related',
    reason: 'Stored SYNTH-REASON-6604.',
  });

  const read = await ctx.asAssistant('notebook.read', { noteID: quince.noteID });

  const text = ctx.readStoreText();

  expect(read).toMatchObject({
    kind: 'found',
    note: {
      title: 'Quince SYNTH-TITLE-4417',
      body: 'Strain SYNTH-EDIT-5512.',
      tags: ['synthtag-3307'],
      links: [{ reason: 'Stored SYNTH-REASON-6604.' }],
    },
  });

  expect({
    noteID: text.includes(quince.noteID),
    sensitive: [
      'SYNTH-TITLE-4417',
      'SYNTH-BODY-8821',
      'synthtag-3307',
      'SYNTH-EDIT-5512',
      'SYNTH-PRIVATE-7719',
      'SYNTH-REASON-6604',
    ].filter((sentinel) => text.includes(sentinel)),
  }).toStrictEqual({ noteID: true, sensitive: [] });
});

test('it lists each notebook tool with its tool name, description and input schema', async () => {
  const ctx = await setupTest();

  const assistant = ctx.assistant();

  const listings = assistant.reach
    .filter((name) => name.startsWith('notebook.'))
    .flatMap((name) => assistant.findListing(name) ?? [])
    .map((listing) => ({
      operation: listing.operation,
      toolName: listing.toolName,
      description: listing.description,
      input: Object.fromEntries(
        Object.entries(listing.input).filter(([key]) => key !== '~standard'),
      ),
    }));

  expect(listings).toMatchInlineSnapshot(`
    [
      {
        "description": "Writes a new note and returns its ID. You see a note only when you open it or find it, so give it a descriptive title and tags. Check notebook_find first when a note on this may exist, and extend that one with notebook_edit. To connect related notes, use notebook_link.",
        "input": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "additionalProperties": false,
          "properties": {
            "body": {
              "description": "The text, in markdown, up to 20,000 characters. Split a longer text into notes linked part-of.",
              "type": "string",
            },
            "isPrivate": {
              "description": "true keeps the note to you: {{ owner.name }} sees it as missing. Leave it out for a note {{ owner.name }} can read.",
              "type": "boolean",
            },
            "tags": {
              "description": "Words that group the note, such as ["research"], up to 20.",
              "items": {
                "type": "string",
              },
              "type": "array",
            },
            "title": {
              "description": "A few words that name the note, up to 200 characters.",
              "type": "string",
            },
          },
          "required": [
            "title",
            "body",
          ],
          "type": "object",
        },
        "operation": "notebook.write",
        "toolName": "notebook_write",
      },
      {
        "description": "Edits a note as a new version, and keeps every older one, which notebook_versions shows. Use it to correct, extend or retitle a note you read. Give at least one of title, body, tags and isPrivate; a field you leave out stays as it is. A retired note can't be edited.",
        "input": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "additionalProperties": false,
          "properties": {
            "body": {
              "description": "A whole new body, in markdown, up to 20,000 characters. To add to the note, send the old text with yours.",
              "type": "string",
            },
            "isPrivate": {
              "description": "true keeps the note to you; false lets {{ owner.name }} read it.",
              "type": "boolean",
            },
            "noteID": {
              "description": "The note's ID, as notebook_write, notebook_list or notebook_find gives it.",
              "field": "id",
              "subjectType": "notebook.note",
              "type": "string",
            },
            "tags": {
              "description": "Tags that replace all the old ones, or [] to clear them.",
              "items": {
                "type": "string",
              },
              "type": "array",
            },
            "title": {
              "description": "A new title.",
              "type": "string",
            },
            "version": {
              "description": "The version you read with notebook_read, such as 3. When the note has changed since, the edit comes back stale with the current version, and changes nothing. Always pass it: without it, the edit applies to whatever version stands when you call.",
              "maximum": 9007199254740991,
              "minimum": 1,
              "type": "integer",
            },
          },
          "required": [
            "noteID",
          ],
          "type": "object",
        },
        "operation": "notebook.edit",
        "toolName": "notebook_edit",
      },
      {
        "description": "Opens a note, and returns its title, tags, whole body and version, with the links to and from it. Use it before you edit or forget a note, because both take the version you read. To see how the note changed, use notebook_versions.",
        "input": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "additionalProperties": false,
          "properties": {
            "noteID": {
              "description": "The note's ID, as notebook_write, notebook_list or notebook_find gives it.",
              "field": "id",
              "subjectType": "notebook.note",
              "type": "string",
            },
          },
          "required": [
            "noteID",
          ],
          "type": "object",
        },
        "operation": "notebook.read",
        "toolName": "notebook_read",
      },
      {
        "description": "Lists your notes, the most recently edited first, each with its ID, title, tags and version. Use it to see what the notebook holds. To search, use notebook_find.",
        "input": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "additionalProperties": false,
          "properties": {
            "after": {
              "additionalProperties": false,
              "description": "The editedAt and noteID of the last note on the page before. Leave it out for the first page.",
              "properties": {
                "editedAtMs": {
                  "field": "time",
                  "maximum": 9007199254740991,
                  "minimum": -9007199254740991,
                  "type": "integer",
                },
                "noteID": {
                  "field": "id",
                  "subjectType": "notebook.note",
                  "type": "string",
                },
              },
              "required": [
                "editedAtMs",
                "noteID",
              ],
              "type": "object",
            },
            "include": {
              "description": "current (the default) for active notes, or all for retired notes too.",
              "enum": [
                "current",
                "all",
              ],
              "type": "string",
            },
            "limit": {
              "description": "The most notes to return, up to 200. Leave it out for every note.",
              "maximum": 200,
              "minimum": 1,
              "type": "integer",
            },
          },
          "type": "object",
        },
        "operation": "notebook.list",
        "toolName": "notebook_list",
      },
      {
        "description": "Finds the notes whose title, body or tags hold your text, the most recently edited first, and returns each with its ID, title, tags and version. Use it to find a note before you read or edit it, and before you write one that may exist. To list notes without a search, use notebook_list.",
        "input": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "additionalProperties": false,
          "properties": {
            "after": {
              "additionalProperties": false,
              "description": "The editedAt and noteID of the last note on the page before. Leave it out for the first page.",
              "properties": {
                "editedAtMs": {
                  "field": "time",
                  "maximum": 9007199254740991,
                  "minimum": -9007199254740991,
                  "type": "integer",
                },
                "noteID": {
                  "field": "id",
                  "subjectType": "notebook.note",
                  "type": "string",
                },
              },
              "required": [
                "editedAtMs",
                "noteID",
              ],
              "type": "object",
            },
            "include": {
              "description": "current (the default) for active notes, or all for retired notes too.",
              "enum": [
                "current",
                "all",
              ],
              "type": "string",
            },
            "limit": {
              "description": "The most notes to return, up to 200. Leave it out for every note.",
              "maximum": 200,
              "minimum": 1,
              "type": "integer",
            },
            "tag": {
              "description": "One tag a note must hold, such as "research".",
              "type": "string",
            },
            "text": {
              "description": "The exact text to look for, in any case, up to 200 characters, such as "flat deposit". Give text, tag or both.",
              "type": "string",
            },
          },
          "type": "object",
        },
        "operation": "notebook.find",
        "toolName": "notebook_find",
      },
      {
        "description": "Lists every version of a note, oldest first, each with its text. Use it to see how a note changed, or to find words that a later edit took out. To read the note as it is now, use notebook_read.",
        "input": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "additionalProperties": false,
          "properties": {
            "noteID": {
              "description": "The note's ID, as notebook_write, notebook_list or notebook_find gives it.",
              "field": "id",
              "subjectType": "notebook.note",
              "type": "string",
            },
          },
          "required": [
            "noteID",
          ],
          "type": "object",
        },
        "operation": "notebook.versions",
        "toolName": "notebook_versions",
      },
      {
        "description": "Links a note to another note or to an event. Use it to record what a note rests on, replaces or disputes, because an ID in the text makes no link. A link that already stands stays as it is, with its first reason.",
        "input": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "additionalProperties": false,
          "properties": {
            "fromNoteID": {
              "description": "The note the link starts from.",
              "field": "id",
              "subjectType": "notebook.note",
              "type": "string",
            },
            "reason": {
              "description": "Why the note relates, up to 500 characters, such as "same landlord".",
              "type": "string",
            },
            "to": {
              "additionalProperties": false,
              "description": "What the note links to, such as { "kind": "note", "noteID": "nte_3k9a" }.",
              "properties": {
                "eventID": {
                  "description": "The ID of the event to link to, such as an eventID that notebook_versions shows. Give it with the kind event.",
                  "type": "string",
                },
                "kind": {
                  "description": "What it links to: another note, or one event, such as one version of a note.",
                  "enum": [
                    "note",
                    "event",
                  ],
                  "type": "string",
                },
                "noteID": {
                  "description": "The ID of the note to link to. Give it with the kind note.",
                  "field": "id",
                  "subjectType": "notebook.note",
                  "type": "string",
                },
              },
              "required": [
                "kind",
              ],
              "type": "object",
            },
            "type": {
              "description": "How the note relates to the other: supersedes replaces it; disputes argues with it, and both stand; part-of belongs to it, as part of a longer note; cites rests on it; related is anything else, so give a reason.",
              "enum": [
                "related",
                "cites",
                "part-of",
                "supersedes",
                "disputes",
              ],
              "type": "string",
            },
          },
          "required": [
            "fromNoteID",
            "to",
            "type",
          ],
          "type": "object",
        },
        "operation": "notebook.link",
        "toolName": "notebook_link",
      },
      {
        "description": "Retires a note you are done with but want to keep, so notebook_list and notebook_find leave it out unless you ask for all. Use it for a note that no longer needs your attention, such as finished research. You can still read it, with every version and link, but not edit it, and no tool brings it back. To erase a note, use notebook_forget.",
        "input": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "additionalProperties": false,
          "properties": {
            "noteID": {
              "description": "The note's ID, as notebook_write, notebook_list or notebook_find gives it.",
              "field": "id",
              "subjectType": "notebook.note",
              "type": "string",
            },
          },
          "required": [
            "noteID",
          ],
          "type": "object",
        },
        "operation": "notebook.retire",
        "toolName": "notebook_retire",
      },
      {
        "description": "Forgets one of your notes for good, with every version and every link to or from it. Use it for a note you no longer need. It can't be undone, so to keep a note out of the way, use notebook_retire.",
        "input": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "additionalProperties": false,
          "properties": {
            "noteID": {
              "description": "The note's ID, as notebook_write, notebook_list or notebook_find gives it.",
              "field": "id",
              "subjectType": "notebook.note",
              "type": "string",
            },
            "version": {
              "description": "The version you read with notebook_read, such as 3. When the note has changed since, the call comes back stale and erases nothing.",
              "maximum": 9007199254740991,
              "minimum": 1,
              "type": "integer",
            },
          },
          "required": [
            "noteID",
            "version",
          ],
          "type": "object",
        },
        "operation": "notebook.forget",
        "toolName": "notebook_forget",
      },
    ]
  `);
});
