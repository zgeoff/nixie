import { expect, test } from 'bun:test';
import { collectNotebookMismatches } from './collect-notebook-mismatches';

test('it finds nothing when the staged log holds the events the plan needs', () => {
  const mismatches = collectNotebookMismatches(
    [
      {
        eventID: 'planned-1',
        atMs: 1000,
        actorID: 'assistant-actor',
        kind: 'notebook.note-written',
        subject: { type: 'notebook.note', id: 'note-1' },
        shortID: 'pond1',
        references: [],
        clear: { version: 1 },
        content: { kind: 'present', payload: { body: { title: 'Pond' } } },
      },
    ],
    new Map([
      [
        'note-1',
        [
          {
            kind: 'notebook.note-written',
            atMs: 1000,
            actorID: 'assistant-actor',
            origin: 'imported',
            shortID: 'pond1',
            references: [],
            clear: { version: 1 },
            payload: { body: { title: 'Pond' } },
          },
        ],
      ],
    ]),
  );

  expect(mismatches).toStrictEqual([]);
});

test('it names the fields of the first differing event, and none of their values', () => {
  const mismatches = collectNotebookMismatches(
    [
      {
        eventID: 'planned-1',
        atMs: 1000,
        actorID: 'assistant-actor',
        kind: 'notebook.note-written',
        subject: { type: 'notebook.note', id: 'note-1' },
        shortID: 'pond1',
        references: [],
        clear: { version: 1 },
        content: { kind: 'present', payload: { body: { title: 'Pond' } } },
      },
    ],
    new Map([
      [
        'note-1',
        [
          {
            kind: 'notebook.note-written',
            atMs: 1000,
            actorID: 'owner-actor',
            origin: 'imported',
            shortID: 'pond1',
            references: [],
            clear: { version: 1 },
            payload: { body: { title: 'Lake' } },
          },
        ],
      ],
    ]),
  );

  expect(mismatches).toStrictEqual([
    {
      what: 'note note-1',
      detail:
        'the staged log holds 1 events where the v1 notebook needs 1; event 1 differs in actorID, payload',
    },
  ]);
});

test('it reports an event the staged log lacks', () => {
  const mismatches = collectNotebookMismatches(
    [
      {
        eventID: 'planned-1',
        atMs: 1000,
        actorID: 'assistant-actor',
        kind: 'notebook.note-written',
        subject: { type: 'notebook.note', id: 'note-1' },
        content: { kind: 'erased', erasedAtMs: null },
      },
    ],
    new Map(),
  );

  expect(mismatches).toStrictEqual([
    {
      what: 'note note-1',
      detail:
        'the staged log holds 0 events where the v1 notebook needs 1; event 1 differs in presence',
    },
  ]);
});
