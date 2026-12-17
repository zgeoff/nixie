import { buildEditNote } from './changes/build-edit-note.ts';
import { buildForgetNote } from './changes/build-forget-note.ts';
import { buildLinkNotes } from './changes/build-link-notes.ts';
import { buildRetireNote } from './changes/build-retire-note.ts';
import { buildWriteNote } from './changes/build-write-note.ts';
import { defineNotebookKit } from './define-notebook-kit.ts';
import { NOTEBOOK_NOTES } from './notes/notebook-notes.ts';
import { buildFindNotes } from './queries/build-find-notes.ts';
import { buildListNotes } from './queries/build-list-notes.ts';
import { buildReadNote } from './queries/build-read-note.ts';
import { buildReadVersions } from './queries/build-read-versions.ts';
import { buildNotebookProjection } from './state/build-notebook-projection.ts';
import type { NotebookContext } from './types.ts';

export interface NotebookOptions {
  // The assistant's actor ID, read on each call, because the distribution learns it only once the
  // kernel binds the installation's actors. Every other actor, the owner included, reads a
  // private note as missing.
  readonly assistantActorID: () => string;
}

// Notes with a version for each edit, links between notes and to events, retirement and
// forgetting.
export function notebook(options: NotebookOptions) {
  const kit = defineNotebookKit();

  const context: NotebookContext = {
    kit,
    isAssistant: (actorID) => actorID === options.assistantActorID(),
  };

  return kit.feature({
    operations: {
      'notebook.write': buildWriteNote(context),
      'notebook.edit': buildEditNote(context),
      'notebook.read': buildReadNote(context),
      'notebook.list': buildListNotes(context),
      'notebook.find': buildFindNotes(context),
      'notebook.versions': buildReadVersions(context),
      'notebook.link': buildLinkNotes(context),
      'notebook.retire': buildRetireNote(context),
      'notebook.forget': buildForgetNote(context),
    },
    projections: [NOTEBOOK_NOTES.projection, buildNotebookProjection(kit)],
  });
}

export type NotebookFeature = ReturnType<typeof notebook>;
