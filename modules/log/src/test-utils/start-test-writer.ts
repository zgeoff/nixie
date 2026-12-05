import { cp, readdir } from 'node:fs/promises';
import { readTestTemplate } from '@heynixie/testing';
import type { Writer } from '../types';
import type { StartWriterOptions } from '../writer/start-writer';
import { startWriter } from '../writer/start-writer';
import type { MigratedDataIO } from './write-migrated-data';
import { writeMigratedData } from './write-migrated-data';

// One io for every start, because the template lookup is cached per io.
const migratedDataIO: MigratedDataIO = {
  createTemplate: readTestTemplate,
  startWriter,
  copyDirectory: (from, to) => cp(from, to, { recursive: true }),
};

// Migrating an empty data directory costs each start about 250 ms, so a start on a missing or empty
// folder copies the migrated template first. A folder that holds any file, or a start with a schema
// of its own, migrates as the writer always does.
export async function startTestWriter(options: StartWriterOptions): Promise<Writer> {
  const isEmpty = await probeEmptyFolder(options.dataDir);

  if (isEmpty && options.schema === undefined) {
    await writeMigratedData(options.dataDir, migratedDataIO);
  }

  return startWriter(options);
}

async function probeEmptyFolder(path: string): Promise<boolean> {
  try {
    const entries = await readdir(path);

    return entries.length === 0;
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return true;
    }

    throw error;
  }
}
