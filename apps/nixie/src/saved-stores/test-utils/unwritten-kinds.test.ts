import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { listNamedKinds } from '@heynixie/kernel/test-utils';
import { buildNixieFeatures } from '../../start/build-nixie-features.ts';
import { LISTED_ACTORS } from '../../start/constants.ts';
import { collectKindIssues } from './collect-kind-issues.ts';
import { SAVED_FILES, SAVED_STORES_FOLDER } from './constants.ts';
import { UNWRITTEN_KINDS } from './unwritten-kinds.ts';

test('it gives a reason for each kind that a projection or a worker names and shapes.txt lacks', async () => {
  const shapes = await Bun.file(join(SAVED_STORES_FOLDER, SAVED_FILES.shapes)).text();

  const kinds = listNamedKinds(buildNixieFeatures(LISTED_ACTORS));

  expect(collectKindIssues(kinds, shapes.split('\n'), UNWRITTEN_KINDS)).toStrictEqual([]);
});
