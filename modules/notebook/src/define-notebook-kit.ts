import { defineFeature } from '@heynixie/kernel';
import { NOTEBOOK_NOTES } from './notes/notebook-notes.ts';
import { NOTEBOOK_MIGRATIONS } from './schema/notebook-migrations.ts';
import type { NotebookKit, NotebookTables } from './types.ts';

// A kit binds to one running host, so each notebook() makes its own.
export function defineNotebookKit(): NotebookKit {
  return defineFeature<NotebookTables>()({
    name: 'notebook',
    subjects: { note: { shortIDPrefix: 'nte', forget: 'plain' } },
    migrations: [...NOTEBOOK_NOTES.migrations, ...NOTEBOOK_MIGRATIONS],
  });
}
