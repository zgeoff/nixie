import { cp } from 'node:fs/promises';
import { readTestTemplate } from '@heynixie/testing';
import { startWriter } from '../writer/start-writer';
import type { MigratedDataIO } from './write-migrated-data';
import { writeMigratedData } from './write-migrated-data';

// The template lookup is cached per io, so every harness shares this one and a worker looks the
// template up once.
const migratedDataIO: MigratedDataIO = {
  createTemplate: readTestTemplate,
  startWriter,
  copyDirectory: (from, to) => cp(from, to, { recursive: true }),
};

export function writeTestMigratedData(dataDir: string): Promise<void> {
  return writeMigratedData(dataDir, migratedDataIO);
}
