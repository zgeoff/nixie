import { buildEditNote } from './operations/build-edit-note.ts';
import { buildFindNotes } from './operations/build-find-notes.ts';
import { buildForgetNote } from './operations/build-forget-note.ts';
import { buildLinkNotes } from './operations/build-link-notes.ts';
import { buildListNotes } from './operations/build-list-notes.ts';
import { buildReadNote } from './operations/build-read-note.ts';
import { buildReadVersions } from './operations/build-read-versions.ts';
import { buildRetireNote } from './operations/build-retire-note.ts';
import { buildWriteNote } from './operations/build-write-note.ts';
import { notebookProjection } from './state/notebook-projection.ts';
import { NOTEBOOK_SCHEMA } from './state/notebook-schema.ts';
import type { Notebook } from './types.ts';

// Notes with a version for each edit, links between notes and to events, retirement and
// forgetting. The notebook is the assistant's: every other actor, the owner included, reads a
// private note as missing.
export function notebook(): Notebook {
  return {
    name: 'notebook',
    schema: NOTEBOOK_SCHEMA,
    projections: [notebookProjection],
    operations: {
      'notebook.write': buildWriteNote(),
      'notebook.edit': buildEditNote(),
      'notebook.read': buildReadNote(),
      'notebook.list': buildListNotes(),
      'notebook.find': buildFindNotes(),
      'notebook.versions': buildReadVersions(),
      'notebook.link': buildLinkNotes(),
      'notebook.retire': buildRetireNote(),
      'notebook.forget': buildForgetNote(),
    },
  };
}
