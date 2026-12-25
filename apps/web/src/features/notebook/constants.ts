export const NOTE_SUBJECT_TYPE = 'notebook.note';
export const PRIVATE_NOTE_NAME = 'a private note';

// The reads that hold what notes say.
export const NOTEBOOK_READS = [
  'notebook.list',
  'notebook.find',
  'notebook.read',
  'notebook.versions',
  'notebook.list-broken-links',
  'notebook.list-linking',
] as const;
