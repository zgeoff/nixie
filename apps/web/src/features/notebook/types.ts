import type { OutputOf } from '@heynixie/contract';

export interface NotebookSearch {
  readonly query?: string;

  // the tags a note must hold, joined by commas
  readonly tags?: string;
  readonly retired?: true;
  readonly self?: true;

  // one agent's notes, by its ID, or system
  readonly whose?: string;
}

export interface NoteSearch extends NotebookSearch {
  // the version to show, or left out for the current one
  readonly version?: number;
}

// A kind of record of another feature that a note can link to.
export interface LinkedRecord {
  readonly type: string;

  // such as: a memory
  readonly words: string;

  // the page that shows it, or left out for a kind with no page
  readonly to?: string;

  // the search that opens one record on that page, or left out for a page that opens none
  readonly buildSearch?: (id: string) => Readonly<Record<string, string>>;
}

export type ReadNote = Extract<OutputOf<'notebook.read'>, { kind: 'note' }>;
