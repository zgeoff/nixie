import { cp } from 'node:fs/promises';
import { readTestTemplate } from '@heynixie/testing';
import { getDataFilePath } from '../data/get-data-file-path';
import type { Writer } from '../types';
import type { StartWriterOptions } from '../writer/start-writer';
import { startWriter } from '../writer/start-writer';
import { writeMigratedData } from './write-migrated-data';

// Migrating an empty data directory costs each start about 250 ms, so a start on a folder with no
// database copies the migrated template first. A start on a folder that holds one keeps its data.
export async function startTestWriter(options: StartWriterOptions): Promise<Writer> {
  const hasDatabase = await Bun.file(getDataFilePath(options.dataDir, 'nixie.db')).exists();

  if (!hasDatabase) {
    await writeMigratedData(options.dataDir, {
      createTemplate: readTestTemplate,
      startWriter,
      copyDirectory: (from, to) => cp(from, to, { recursive: true }),
    });
  }

  return startWriter(options);
}
