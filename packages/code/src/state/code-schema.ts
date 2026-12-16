import type { Schema } from '@heynixie/core';

// Released revisions never change. The tables hold IDs, sizes and scopes only: the program's
// output, each file's path and its bytes stay in the sealed run event.
export const CODE_SCHEMA: Schema = {
  owner: 'code',
  revisions: [
    {
      name: 'create-runs-and-files',
      statements: [
        `CREATE TABLE code_runs (
          run_id TEXT PRIMARY KEY,
          event_id TEXT NOT NULL UNIQUE,
          scope TEXT NOT NULL
        ) STRICT`,
        `CREATE TABLE code_files (
          file_id TEXT PRIMARY KEY,
          run_id TEXT NOT NULL,
          event_id TEXT NOT NULL,
          scope TEXT NOT NULL,
          bytes INTEGER NOT NULL,
          media_type TEXT NOT NULL
        ) STRICT`,
        'CREATE INDEX code_files_event ON code_files (event_id)',
        `CREATE TABLE code_sends (
          event_id TEXT PRIMARY KEY,
          file_id TEXT NOT NULL,
          scope TEXT NOT NULL
        ) STRICT`,
        'CREATE INDEX code_sends_file ON code_sends (file_id)',
      ],
    },
  ],
};
