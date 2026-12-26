import type { ImportRecord } from '@heynixie/events/import';
import invariant from 'tiny-invariant';
import type { ImportBuild } from '../import/build-import-records.ts';

// The records of a build a test expects to succeed.
export function getImportRecords(built: ImportBuild): readonly ImportRecord[] {
  invariant(built.kind === 'records', () => `the import did not build: ${JSON.stringify(built)}`);

  return built.records;
}
