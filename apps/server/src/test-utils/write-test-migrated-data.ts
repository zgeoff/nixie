import { cp } from 'node:fs/promises';
import { startWriter } from '@heynixie/log/storage';
import type { MigratedDataIO } from '@heynixie/log/test-utils';
import { writeMigratedData } from '@heynixie/log/test-utils';
import { readTestTemplate } from '@heynixie/testing';

// One io for every start, because the template lookup is cached per io.
const migratedDataIO: MigratedDataIO = {
  createTemplate: readTestTemplate,
  startWriter,
  copyDirectory: (from, to) => cp(from, to, { recursive: true }),
};

export function writeTestMigratedData(dataDir: string): Promise<void> {
  return writeMigratedData(dataDir, migratedDataIO);
}
