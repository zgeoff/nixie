import type { OutputOf } from '@heynixie/contract';

export interface NotebookSearch {
  readonly query?: string;

  // the tags a note must hold, joined by commas
  readonly tags?: string;
  readonly retired?: true;
  readonly private?: true;
}

export interface NoteSearch {
  // the version to show, or left out for the current one
  readonly version?: number;
  readonly private?: true;
}

export type ReadNote = Extract<OutputOf<'notebook.read'>, { kind: 'note' }>;
