import type { Migration } from '@heynixie/kernel';
import { addSpeechAccount } from './add-speech-account.ts';
import { createCallsTables } from './create-calls-tables.ts';
import { createToolUsesTable } from './create-tool-uses-table.ts';

export const CALLS_MIGRATIONS: readonly Migration[] = [
  { name: 'create-calls', up: createCallsTables },
  { name: 'create-tool-uses', up: createToolUsesTable },
  { name: 'add-speech-account', up: addSpeechAccount },
  { name: 'drop-speech-key', up: (db) => db.schema.dropTable('calls_speech').execute() },
];
