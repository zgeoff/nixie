import { expect, onTestFinished, test } from 'bun:test';
import { openLocalKeyRing } from '@heynixie/events';
import { createTestStore } from '@heynixie/storage/test-utils';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { createInstallation } from '../installation/create-installation.ts';
import { buildSubjectsService } from '../test-utils/build-subjects-service.ts';
import { buildTestService } from '../test-utils/build-test-service.ts';
import { createTestIDs } from '../test-utils/create-test-ids.ts';
import { manualClock } from '../test-utils/manual-clock.ts';
import { buildTestPlan, startInstalledHost } from '../test-utils/start-installed-host.ts';
import type { Feature, Service } from '../types.ts';
import { findWakeTypeIssue } from './find-wake-type-issue.ts';

async function setupTest() {
  const opened = await createTestStore([]);

  const store = { ...opened, close: () => Promise.resolve() };

  const opening = {
    keyRing: openLocalKeyRing(new Uint8Array(32).fill(1)),
    clock: manualClock(0),
    ids: createTestIDs(),
    roles: { owner: 'Owner' },
  };

  await createInstallation(store, {
    ...opening,
    build: () => ({ plan: buildTestPlan({ features: [] }), imports: [] }),
  });

  const kit = defineFeature<object>()({
    name: 'garden',
    subjects: { bed: { shortIDPrefix: 'bed', forget: 'plain' } },
    migrations: [],
  });

  return {
    buildGarden: (subjectTypes: readonly string[]) =>
      kit.feature({
        operations: {},
        workers: [
          kit.worker({
            name: 'weeder',
            everyMs: 60_000,
            wakesOn: { subjectTypes },
            work: () => Promise.resolve(),
          }),
        ],
      }),
    buildSprinkler: (subjectTypes: readonly string[]) =>
      buildTestService({
        key: 'sprinkler',
        start: () => ({
          workers: [
            {
              name: 'spray',
              everyMs: 60_000,
              wakesOn: { subjectTypes },
              work: () => Promise.resolve(),
            },
          ],
        }),
      }).service,
    start: async (features: readonly Feature[], services: readonly Service[]) => {
      const started = await startInstalledHost(store, { ...opening, features, services });

      if (started.kind === 'started') {
        onTestFinished(() => started.host.stop({ graceMs: 0 }));
      }

      return started.kind === 'started' ? { kind: 'started' } : started;
    },
  };
}

test.each([
  { name: 'a declared type', types: ['garden.bed'], issue: null },
  { name: 'no type', types: [], issue: null },
  {
    name: 'a type nothing declares',
    types: ['garden.bed', 'garden.hose'],
    issue:
      'the worker garden/weeder wakes on the subject type garden.hose, which no installed feature or service declares',
  },
])('#findWakeTypeIssue answers $issue for a worker that wakes on $name', (row) => {
  const issue = findWakeTypeIssue(
    [
      {
        name: 'garden',
        workers: [
          {
            name: 'weeder',
            everyMs: 1,
            wakesOn: { subjectTypes: row.types },
            work: () => Promise.resolve(),
          },
        ],
      },
    ],
    new Set(['garden.bed']),
  );

  expect(issue).toBe(row.issue);
});

test("#startHost refuses a feature's worker that wakes on a subject type nothing installed declares", async () => {
  const ctx = await setupTest();
  const started = await ctx.start([ctx.buildGarden(['garden.hose'])], []);

  expect(started).toStrictEqual({
    kind: 'refused',
    reason: 'installation',
    detail:
      'the worker garden/weeder wakes on the subject type garden.hose, which no installed feature or service declares',
  });
});

test("#startHost refuses a service's worker that wakes on a subject type nothing installed declares", async () => {
  const ctx = await setupTest();
  const started = await ctx.start([], [ctx.buildSprinkler(['agent.thread'])]);

  expect(started).toStrictEqual({
    kind: 'refused',
    reason: 'installation',
    detail:
      'the worker sprinkler/spray wakes on the subject type agent.thread, which no installed feature or service declares',
  });
});

test("#startHost starts workers that wake on the kernel's hold and on a type a service declares", async () => {
  const ctx = await setupTest();

  const started = await ctx.start(
    [ctx.buildGarden(['kernel.hold', 'agent.thread'])],
    [ctx.buildSprinkler(['garden.bed', 'kernel.hold']), buildSubjectsService('agent', ['thread'])],
  );

  expect(started).toStrictEqual({ kind: 'started' });
});
