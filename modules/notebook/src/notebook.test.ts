import { expect, test } from 'bun:test';
import { startNotebookTestHost } from './test-utils/start-notebook-test-host.ts';

function setupTest() {
  return startNotebookTestHost({ startMs: Date.parse('2031-05-02T08:00:00.000Z') });
}

test.each([
  ['notebook.edit', { body: 'Changed.' }, { isPrivate: true }],
  ['notebook.retire', {}, {}],
  ['notebook.forget', { version: 1 }, {}],
] as const)(
  'it answers %s on a private note to the owner as not found, and changes nothing',
  async (name, extra, recorded) => {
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
        sentence: 'There is no note with that ID.',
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
        "description": "Writes a new note and returns its ID. You see a note only when you open it with notebook_read or find it with notebook_find, so give it a descriptive title and tags. Use notebook_link to connect related notes.",
        "input": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "additionalProperties": false,
          "properties": {
            "body": {
              "description": "The text of the note, in markdown, up to 20,000 characters.",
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
        "description": "Edits a note as a new version, and keeps every older version, which {{ owner.name }} can read. Use it to correct, extend or retitle a note you read. Pass the version you read, so an edit never overwrites a version you have not seen: an edit from an older version comes back stale with the current version, and changes nothing. A retired note can't be edited.",
        "input": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "additionalProperties": false,
          "properties": {
            "body": {
              "description": "A whole new body, in markdown. Leave it out to keep the body.",
              "type": "string",
            },
            "isPrivate": {
              "description": "true keeps the note to you; false lets {{ owner.name }} read it.",
              "type": "boolean",
            },
            "noteID": {
              "description": "The note ID that notebook_write, notebook_list or notebook_find returned.",
              "field": "id",
              "subjectType": "notebook.note",
              "type": "string",
            },
            "tags": {
              "description": "Tags that replace all the tags, or [] to clear them.",
              "items": {
                "type": "string",
              },
              "type": "array",
            },
            "title": {
              "description": "A new title. Leave it out to keep the title.",
              "type": "string",
            },
            "version": {
              "description": "The version you read with notebook_read, such as 3.",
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
        "description": "Opens a note from your notebook. It returns the title, tags, body and version, with the links to and from the note. Use it before you edit a note, because notebook_edit needs the version you read.",
        "input": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "additionalProperties": false,
          "properties": {
            "noteID": {
              "description": "The note ID that notebook_write, notebook_list or notebook_find returned.",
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
              "description": "The editedAtMs and noteID of the last note of the page before, for the next page.",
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
              "description": "The most notes to return. Leave it out for every note.",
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
        "description": "Finds notes whose title, body or tags hold the text, in any case, and returns each with its ID, title, tags and version, the most recently edited first. Use it to find a note before you read or edit it, and before you write one that may exist. To list notes without a search, use notebook_list.",
        "input": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "additionalProperties": false,
          "properties": {
            "after": {
              "additionalProperties": false,
              "description": "The editedAtMs and noteID of the last note of the page before, for the next page.",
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
              "description": "The most notes to return. Leave it out for every note.",
              "maximum": 200,
              "minimum": 1,
              "type": "integer",
            },
            "tag": {
              "description": "One tag a note must hold, such as "research".",
              "type": "string",
            },
            "text": {
              "description": "The words to look for, such as "flat deposit", up to 200 characters.",
              "type": "string",
            },
          },
          "type": "object",
        },
        "operation": "notebook.find",
        "toolName": "notebook_find",
      },
      {
        "description": "Lists every version of a note, oldest first, each with the text you may read. Use it to see how a note changed, or to find words that a later edit took out. To read the note as it is now, use notebook_read.",
        "input": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "additionalProperties": false,
          "properties": {
            "noteID": {
              "description": "The note ID that notebook_write, notebook_list or notebook_find returned.",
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
        "description": "Links a note to another note or to an event, and returns linked. Use it to record what a note rests on, replaces or disputes. An ID in the text makes no link. Linking the same two ends with the same type again returns already-linked.",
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
              "description": "Why the note relates, one line of up to 500 characters, such as "same landlord". Leave it out for no reason.",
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
              "description": "How the note relates to what it links to.",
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
        "description": "Retires a note you are done with but want to keep, so notebook_list and notebook_find leave it out unless asked for all. Use it for a note that no longer needs your attention, such as finished research. A retired note keeps every version and link, and you can still read it, but not edit it.",
        "input": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "additionalProperties": false,
          "properties": {
            "noteID": {
              "description": "The note ID that notebook_write, notebook_list or notebook_find returned.",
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
        "description": "Forgets one of your notes for good, with every version and every link from it. The note is erased at once, and it can't be undone. Use it for a note you no longer need. To keep a note out of the way, use notebook_retire. Give the version you read, so you never erase a version you have not seen: a forget from an older version comes back stale and erases nothing.",
        "input": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "additionalProperties": false,
          "properties": {
            "noteID": {
              "description": "The note ID that notebook_write, notebook_list or notebook_find returned.",
              "field": "id",
              "subjectType": "notebook.note",
              "type": "string",
            },
            "version": {
              "description": "The version you read with notebook_read, such as 3.",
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
