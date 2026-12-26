import { createV1TestSource } from '@heynixie/v1-import/test-utils';
import type { V1TestSource } from '@heynixie/v1-import/test-utils';
import type { V1TaskSource } from '../types';
import { buildV1TaskContents } from './build-v1-task-contents';

// A v1 source in memory that holds the tables and columns the tasks importer reads, filled from
// plain v1 data.
export function seedV1TaskSource(data: V1TaskSource, headAtMs: number): V1TestSource {
  const contents = buildV1TaskContents(data);

  return createV1TestSource({ records: [], extraSQL: [...contents.extraSQL], headAtMs });
}
