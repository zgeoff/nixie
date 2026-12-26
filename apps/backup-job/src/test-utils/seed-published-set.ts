import { join } from 'node:path';
import { SET_FILES } from '@heynixie/backup-set';
import type { Repositories } from '../types.ts';
import { buildMockSnapshotMark } from './build-mock-snapshot-mark.ts';
import { writeStagedSet } from './write-staged-set.ts';

export interface PublishedSetFacts {
  readonly publish: number;
  readonly logSeq: number;
  readonly folder: string;
}

// Leaves in two empty repositories what an earlier job published, with fewer calls than a job makes.
export async function seedPublishedSet(
  repositories: Repositories,
  facts: PublishedSetFacts,
): Promise<void> {
  const set = writeStagedSet(facts.folder, { set: facts.publish, logSeq: facts.logSeq });

  const mark = buildMockSnapshotMark({
    publish: facts.publish,
    logSeq: facts.logSeq,
    copyID: `copy-${String(facts.publish)}`,
    set: facts.publish,
  });

  await Promise.all([
    repositories.data
      .writePaths([join(set, SET_FILES.data)], mark)
      .then((snapshotID) => repositories.data.finishSnapshot(snapshotID)),
    repositories.keys.writeFile(join(set, SET_FILES.keys), SET_FILES.keys, mark),
  ]);
}
