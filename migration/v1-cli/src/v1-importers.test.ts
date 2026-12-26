import { expect, onTestFinished, test } from 'bun:test';
import { systemIDs } from '@heynixie/nixie';
import { buildV1Record, createV1TestSource } from '@heynixie/v1-import/test-utils';
import type { V1TestSourceContents } from '@heynixie/v1-import/test-utils';
import { buildV1RuleSQL } from '@heynixie/v1-rules/test-utils';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { buildNixieForImport } from './build-nixie-for-import.ts';
import { createImportPlan } from './create-import-plan.ts';
import type { BuildForImport } from './types.ts';
import { V1_IMPORTERS } from './v1-importers.ts';

// The importer of one area for the distribution that `build` makes, and a made-up v1 for it to check.
async function setupTest(
  area: string,
  contents: Partial<V1TestSourceContents>,
  build: BuildForImport,
) {
  const plan = await createImportPlan(
    { sourceDir: '', ownerZone: null, definitionsDir: null, v1ConfigFile: null },
    { build, importers: V1_IMPORTERS, clock: systemClock, ids: systemIDs },
  );

  const v1 = createV1TestSource({ records: [], extraSQL: [], ...contents });

  onTestFinished(() => {
    v1.close();
  });

  const importer = plan.importers.find((candidate) => candidate.name === area);

  invariant(importer !== undefined, `no importer has the name ${area}`);

  return { importer, source: v1.source };
}

test.each([
  [
    'conversation',
    { records: [buildV1Record({ sequence: 1, kind: 'owner_message', thread: 'conversation' })] },
    'records',
  ],
  [
    'conversation',
    { records: [buildV1Record({ sequence: 1, kind: 'model.reply', thread: 'conversation' })] },
    'records',
  ],
  [
    'places',
    {
      extraSQL: buildV1RuleSQL({
        inForce: [{ id: 'place-blocked', outcome: 'deny', destinations: ['ads.example'] }],
      }),
    },
    'rules',
  ],
  [
    'tasks',
    {
      extraSQL: ['CREATE TABLE tasks (task_id TEXT)', "INSERT INTO tasks VALUES ('meterrun01')"],
    },
    'tasks',
  ],
  [
    'devices',
    {
      extraSQL: ['CREATE TABLE passkeys (passkey_id TEXT)', "INSERT INTO passkeys VALUES ('key')"],
    },
    'passkeys',
  ],
] as const)(
  'it refuses the %s of v1 for a distribution without them',
  async (area, contents, table) => {
    const ctx = await setupTest(area, contents, (actors, parts) => {
      const standard = buildNixieForImport(actors, parts);

      return { ...standard, plan: { ...standard.plan, features: [], services: [] } };
    });

    const refusals = await ctx.importer.check(ctx.source);

    expect(refusals).toStrictEqual([
      {
        code: 'feature-left-out',
        detail: `your distribution has no ${area}, and v1 holds rows of it in ${table}. Add the feature to your distribution and import again.`,
      },
    ]);
  },
);

test.each([
  [
    'loop',
    {
      records: [
        buildV1Record({ sequence: 1, kind: 'model.reply', thread: 'conversation' }),
        buildV1Record({
          sequence: 2,
          kind: 'model.reply_voided',
          thread: 'conversation',
          payload: '{"replySequence":1}',
        }),
      ],
    },
  ],
  [
    'conversation',
    {
      records: [
        buildV1Record({ sequence: 1, kind: 'model.reply', thread: 'conversation' }),
        buildV1Record({
          sequence: 2,
          kind: 'model.reply_voided',
          thread: 'conversation',
          payload: '{"replySequence":1}',
        }),
      ],
    },
  ],
  [
    'conversation',
    { records: [buildV1Record({ sequence: 1, kind: 'record.purged', payload: '{}' })] },
  ],
  ['places', { extraSQL: buildV1RuleSQL({ inForce: [{ id: 'no-mail', outcome: 'deny' }] }) }],
  [
    'tasks',
    {
      extraSQL: ['CREATE TABLE tasks (task_id TEXT)', "INSERT INTO tasks VALUES ('conversation')"],
    },
  ],
] as const)(
  'it refuses no row of another area for a distribution without %s',
  async (area, contents) => {
    const ctx = await setupTest(area, contents, (actors, parts) => {
      const standard = buildNixieForImport(actors, parts);

      return { ...standard, plan: { ...standard.plan, features: [], services: [] } };
    });

    const refusals = await ctx.importer.check(ctx.source);

    expect(refusals).toStrictEqual([]);
  },
);

test('it refuses conversation history without the agent that resumes it', async () => {
  const contents = {
    records: [buildV1Record({ sequence: 1, kind: 'owner_message', thread: 'conversation' })],
  };

  const ctx = await setupTest('loop', contents, (actors, parts) => {
    const standard = buildNixieForImport(actors, parts);
    const features = standard.plan.features.filter((feature) => feature.name !== 'agent');
    const services = standard.plan.services?.filter((service) => service.key !== 'agent') ?? [];

    return { ...standard, plan: { ...standard.plan, features, services } };
  });

  const refusals = await ctx.importer.check(ctx.source);

  expect(refusals).toMatchObject([{ code: 'feature-left-out' }]);
});

test('it finds a feature that the distribution installs only beside a files folder', async () => {
  const contents = {
    extraSQL: buildV1RuleSQL({
      inForce: [{ id: 'place-blocked', outcome: 'deny', destinations: ['ads.example'] }],
    }),
  };

  const ctx = await setupTest('places', contents, (actors, parts) => {
    const standard = buildNixieForImport(actors, parts);
    const features = parts.fileStorage === undefined ? [] : standard.plan.features;

    return { ...standard, plan: { ...standard.plan, features } };
  });

  const refusals = await ctx.importer.check(ctx.source);

  expect(refusals).toStrictEqual([]);
});
