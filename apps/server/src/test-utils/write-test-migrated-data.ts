import { cp } from 'node:fs/promises';
import { startWriter } from '@heynixie/log/storage';
import { writeMigratedData } from '@heynixie/log/test-utils';
import { readTestTemplate } from '@heynixie/testing';

export function writeTestMigratedData(dataDir: string): Promise<void> {
  return writeMigratedData(dataDir, {
    createTemplate: readTestTemplate,
    startWriter,
    copyDirectory: (from, to) => cp(from, to, { recursive: true }),
  });
}
