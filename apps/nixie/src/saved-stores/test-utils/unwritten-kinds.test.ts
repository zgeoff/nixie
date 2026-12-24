import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { listNamedKinds } from '@heynixie/kernel/test-utils';
import { createFakeRuntime } from '@heynixie/sandboxes/test-utils';
import { systemClock } from '@zgeoff/std';
import { buildNixie } from '../../start/build-nixie.ts';
import { LISTED_ACTORS } from '../../start/constants.ts';
import { systemIDs } from '../../start/system-ids.ts';
import { collectKindIssues } from './collect-kind-issues.ts';
import { SAVED_FILES, SAVED_STORES_FOLDER } from './constants.ts';
import { UNWRITTEN_KINDS } from './unwritten-kinds.ts';

test('it gives a reason for each kind that a projection or a worker names and shapes.txt lacks', async () => {
  const shapes = await Bun.file(join(SAVED_STORES_FOLDER, SAVED_FILES.shapes)).text();

  // The sandboxes service is in a plan only when the plan has a runtime for it.
  const kinds = listNamedKinds(
    buildNixie(LISTED_ACTORS, {
      homeZone: 'UTC',
      clock: systemClock,
      ids: systemIDs,
      log: () => {},
      code: { runtime: createFakeRuntime().runtime, image: 'orchard-code' },
    }).plan,
  );

  expect(collectKindIssues(kinds, shapes.split('\n'), UNWRITTEN_KINDS)).toStrictEqual([]);
});
