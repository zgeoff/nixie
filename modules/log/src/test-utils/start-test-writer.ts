import { cp, readdir } from 'node:fs/promises';
import { readTestTemplate } from '@heynixie/testing';
import type { Writer } from '../types';
import type { StartWriterOptions } from '../writer/start-writer';
import { startWriter } from '../writer/start-writer';
import { createMigratedTemplate } from './write-migrated-data';

// The template's key hashes every input file, about 50 ms a lookup, and no input changes during a
// run, so each worker looks the template up once. A failed lookup is forgotten, so the next start
// tries again.
let template: Promise<string> | undefined;

// Migrating an empty data directory costs each start about 250 ms, so a start on a missing or empty
// folder copies the migrated template first. A folder that holds any file, or a start with a schema
// of its own, migrates as the writer always does.
export async function startTestWriter(options: StartWriterOptions): Promise<Writer> {
  const isEmpty = await probeEmptyFolder(options.dataDir);

  if (isEmpty && options.schema === undefined) {
    template ??= createMigratedTemplate({ createTemplate: readTestTemplate, startWriter });

    const lookup = template;

    try {
      const templateDir = await lookup;

      await cp(templateDir, options.dataDir, { recursive: true });
    } catch (error) {
      if (template === lookup) {
        template = undefined;
      }

      throw error;
    }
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
