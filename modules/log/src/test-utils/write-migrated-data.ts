import { join } from 'node:path';
import type { TestTemplateOptions } from '@heynixie/testing';
import { sql } from 'kysely';
import type { Writer } from '../types';
import type { StartWriterOptions } from '../writer/start-writer';

export interface MigratedDataIO {
  readonly createTemplate: (options: TestTemplateOptions) => Promise<string>;

  readonly startWriter: (options: StartWriterOptions) => Promise<Pick<Writer, 'db' | 'stop'>>;

  readonly copyDirectory: (from: string, to: string) => Promise<void>;
}

const repoRoot = join(import.meta.dir, '..', '..', '..', '..');

export type MigratedTemplateIO = Pick<MigratedDataIO, 'createTemplate' | 'startWriter'>;

// Migrating an empty data directory costs an in-process start about 100 ms of CPU, measured on
// 2 vCPUs, so one writer per run migrates a template that each start copies. The test script builds
// it before the workers start, and the options live here so each start computes the same key.
export function createMigratedTemplate(io: MigratedTemplateIO): Promise<string> {
  return io.createTemplate({
    name: 'nixie-migrated-data',
    root: repoRoot,

    inputs: ['libs/db/src/**/*', 'modules/log/src/**/*', 'bun.lock'],
    exclude: ['{libs/db,modules/log}/src/**/*.test.{ts,tsx}'],
    writeInTempDir: true,
    write: async (building) => {
      const writer = await io.startWriter({ dataDir: building });

      // The writer that migrates the template claims an epoch, and a copy must start at the epoch
      // that an empty data directory starts at.
      try {
        await sql`drop table writer_epoch`.execute(writer.db);
      } finally {
        await writer.stop();
      }
    },
  });
}

// The template's key hashes every input file, about 55 ms a lookup, and no input changes during a
// run, so each io looks the template up once per worker. A failed lookup or copy is forgotten, so
// the next write looks the template up again.
const templates = new WeakMap<MigratedDataIO, Promise<string>>();

export async function writeMigratedData(dataDir: string, io: MigratedDataIO): Promise<void> {
  const lookup = templates.get(io) ?? createMigratedTemplate(io);

  templates.set(io, lookup);

  try {
    const template = await lookup;

    await io.copyDirectory(template, dataDir);
  } catch (error) {
    if (templates.get(io) === lookup) {
      templates.delete(io);
    }

    throw error;
  }
}
