import { expect, test } from 'bun:test';
import type { JsonObject } from '@heynixie/core';
import type { NotebookEvent } from '../types.ts';
import { parseNotebookEvent } from './parse-notebook-event.ts';

test.each<NotebookEvent>([
  {
    kind: 'notebook.written',
    payload: {
      noteID: 'n-1',
      shortID: null,
      title: 'Wood stain',
      body: '',
      tags: ['shed'],
      isPrivate: false,
    },
  },
  {
    kind: 'notebook.written',
    payload: {
      noteID: 'n-1',
      shortID: 'abc123',
      title: 'Wood stain',
      body: 'Oak.',
      tags: [],
      isPrivate: true,
    },
  },
  {
    kind: 'notebook.edited',
    payload: { version: 2, title: 'Wood stain', body: 'Walnut.', tags: [], isPrivate: false },
  },
  { kind: 'notebook.retired', payload: {} },
  {
    kind: 'notebook.linked',
    payload: { to: { kind: 'note', noteID: 'n-2' }, type: 'related', reason: null },
  },
  {
    kind: 'notebook.linked',
    payload: { to: { kind: 'event', eventID: 'e-9' }, type: 'cites', reason: 'the order' },
  },
])('it accepts a well-formed $kind', (event) => {
  const text = JSON.stringify(event.payload);
  const payload: JsonObject = JSON.parse(text);

  expect(parseNotebookEvent(event.kind, payload)).toStrictEqual({
    kind: 'valid',
    input: event,
  });
});

test.each([
  [
    'notebook.written',
    { shortID: null, title: 'x', body: '', tags: [], isPrivate: false },
    'notebook.written needs a valid noteID',
  ],
  [
    'notebook.written',
    { noteID: 'n-1', shortID: null, title: ' ', body: '', tags: [], isPrivate: false },
    'notebook.written needs a valid title',
  ],
  [
    'notebook.written',
    { noteID: 'n-1', shortID: null, title: 'x', body: '', tags: [''], isPrivate: false },
    'notebook.written needs a valid tags',
  ],
  [
    'notebook.edited',
    { version: 1, title: 'x', body: '', tags: [], isPrivate: false },
    'notebook.edited needs a valid version',
  ],
  [
    'notebook.edited',
    { version: 2, title: 'x', body: '', tags: [], isPrivate: 'no' },
    'notebook.edited needs a valid isPrivate',
  ],
  [
    'notebook.linked',
    { to: { kind: 'memory', id: 'm-1' }, type: 'related', reason: null },
    'notebook.linked needs a valid to',
  ],
  [
    'notebook.linked',
    { to: { kind: 'note', noteID: 'n-2' }, type: 'likes', reason: null },
    'notebook.linked needs a valid type',
  ],
  ['notebook.unlinked', {}, 'notebook.unlinked is not a notebook event kind'],
])('it refuses %s with %o', (kind, payload, issue) => {
  expect(parseNotebookEvent(kind, payload)).toStrictEqual({ kind: 'invalid', issue });
});
