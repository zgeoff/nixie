import { expect, onTestFinished, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openEventLog, openLocalKeyRing } from '@heynixie/events';
import { readInstallation } from '@heynixie/kernel/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import type { ConversionSession } from '../extension/types.ts';
import { createAskingFeature } from '../test-utils/create-asking-feature.ts';
import { createKernelTestTarget } from '../test-utils/create-kernel-test-target.ts';
import { createV1Source } from '../test-utils/create-v1-source.ts';
import { openTargetStore } from '../test-utils/open-target-store.ts';
import { runImport } from './run-import.ts';

async function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'v1-import-kernel-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const files = await createV1Source(folder, {
    deploymentKeyText: Buffer.from(new Uint8Array(32).fill(7)).toString('base64'),
    withErasure: true,
  });

  const targetDir = join(folder, 'v2');
  const targetKeyFile = join(folder, 'root.key');

  mkdirSync(targetDir);
  writeFileSync(targetKeyFile, new Uint8Array(32).fill(3), { mode: 0o600 });

  const garden = createAskingFeature();
  const kernel = createKernelTestTarget({ features: [garden.feature], policy: garden.policy });
  const target = kernel.target;

  const options = {
    sourceDir: files.sourceDir,
    keyFile: files.keyFile,
    fingerprintFile: files.fingerprintFile,
    targetPath: join(targetDir, 'nixie.db'),
    targetKeyFile,
    filesDir: files.filesDir,
  };

  const keyRing = openLocalKeyRing(new Uint8Array(32).fill(3));

  // Starts the imported store as nixie start does, and stops it at the test's end unless the test
  // stopped it first. The host closes the store when it stops.
  const startImported = async () => {
    const opened = await openTargetStore(options.targetPath);

    invariant(opened.kind === 'opened', `the imported store opens: ${JSON.stringify(opened)}`);

    const started = await kernel.startImported(opened.store, keyRing);

    invariant(started.kind === 'started', `the imported store starts: ${JSON.stringify(started)}`);

    const stopping: { done: Promise<unknown> | null } = { done: null };

    const stop = () => {
      stopping.done ??= started.host.stop({ graceMs: 0 });

      return stopping.done;
    };

    onTestFinished(stop);

    return { store: opened.store, host: started.host, stop };
  };

  return { options, target, startImported, keyRing };
}

test('it imports through the kernel, and a start afterwards keeps the imported and generated actor IDs the manifest lists', async () => {
  const ctx = await setupTest();
  const outcome = await runImport(ctx.options, [], ctx.target);
  const started = await ctx.startImported();

  const store = started.store;

  invariant(outcome.kind === 'imported', `expected an import: ${JSON.stringify(outcome)}`);

  const log = openEventLog({
    keyRing: ctx.keyRing,
    ids: { uuid: () => crypto.randomUUID() },
    projections: [],
    inMemory: [],
  });

  const ownerMessage = await store.withReadTransaction((tx) =>
    log.readEnvelope(tx, '6f1d3a52-6a4e-4a8b-9a63-0d6c1e7f2b10'),
  );

  const installation = await readInstallation(store);

  const received: unknown = {
    hostActors: [...started.host.actors].map(([role, actor]) => ({ role, id: actor.id })),
    ownerMessageActorID: ownerMessage?.actorID,
    state: installation?.state,
    storedActors: installation?.summary?.manifest['actors'],
    storedGeneratedActors: installation?.summary?.manifest['generatedActors'],
  };

  expect(received).toStrictEqual({
    hostActors: [
      { role: 'owner', id: outcome.manifest.actors.find((actor) => actor.role === 'owner')?.id },
      {
        role: 'assistant',
        id: outcome.manifest.actors.find((actor) => actor.role === 'assistant')?.id,
      },
      { role: 'host', id: expect.any(String) },
    ],
    ownerMessageActorID: outcome.manifest.actors.find((actor) => actor.role === 'owner')?.id,
    state: 'active',
    storedActors: outcome.manifest.actors,
    storedGeneratedActors: [
      { role: 'host', id: started.host.actors.get('host')?.id, label: 'Host' },
    ],
  });
});

test('it keeps the imported actor IDs across a restart', async () => {
  const ctx = await setupTest();

  await runImport(ctx.options, [], ctx.target);

  const first = await ctx.startImported();

  const firstIDs = [...first.host.actors].map(([role, actor]) => [role, actor.id]);

  await first.stop();

  const second = await ctx.startImported();

  expect([...second.host.actors].map(([role, actor]) => [role, actor.id])).toStrictEqual(firstIDs);
});

test('it hands back the refusal of an import that throws, and leaves no installation', async () => {
  const ctx = await setupTest();

  const refusing = {
    name: 'synthetic',
    tables: [],
    check: () => Promise.resolve([]),
    run: () =>
      Promise.resolve({
        counts: {},
        excluded: [],
        accounted: {},
        refusals: [{ code: 'synthetic-rows', detail: 'the synthetic rows do not fit' }],
      }),
    verify: () => Promise.resolve([]),
  };

  const outcome = await runImport(ctx.options, [refusing], ctx.target);

  expect({ outcome, left: existsSync(ctx.options.targetPath) }).toStrictEqual({
    outcome: {
      kind: 'refused',
      code: 'synthetic-rows',
      detail: 'the synthetic rows do not fit',
      refusals: [{ code: 'synthetic-rows', detail: 'the synthetic rows do not fit' }],
    },
    left: false,
  });
});

test('it acts in the conversion window on a conversion-mode host, then activates', async () => {
  const ctx = await setupTest();

  const converting = {
    name: 'synthetic',
    tables: [],
    check: () => Promise.resolve([]),
    run: () => Promise.resolve({ counts: {}, excluded: [], accounted: {} }),
    convert: async (_source: unknown, session: ConversionSession) => {
      const asked = await session.act('owner', 'kernel.questions', {});

      return {
        applied: [{ what: 'synthetic definition', detail: asked.kind }],
        pending: [],
        unrepresentable: [],
      };
    },
    verify: () => Promise.resolve([]),
  };

  const outcome = await runImport(ctx.options, [converting], ctx.target);

  expect(outcome).toMatchObject({
    kind: 'imported',
    manifest: { conversions: { synthetic: { applied: [{ detail: 'done' }] } } },
  });
});

test('it fills the new installation after the history of every importer, and before the first conversion', async () => {
  const ctx = await setupTest();

  const steps: string[] = [];

  const kernel = createKernelTestTarget({
    imports: [
      () => {
        steps.push('fill');

        return Promise.resolve();
      },
    ],
  });

  const buildStep = (name: string) => ({
    name,
    tables: [],
    check: () => Promise.resolve([]),
    run: () => {
      steps.push(`run ${name}`);

      return Promise.resolve({ counts: {}, excluded: [], accounted: {} });
    },
    convert: () => {
      steps.push(`convert ${name}`);

      return Promise.resolve({ applied: [], pending: [], unrepresentable: [] });
    },
    verify: () => Promise.resolve([]),
  });

  await runImport(ctx.options, [buildStep('first'), buildStep('second')], kernel.target);

  expect(steps).toStrictEqual([
    'run first',
    'run second',
    'fill',
    'convert first',
    'convert second',
  ]);
});

test('it refuses with the reason when the distribution cannot fill the new installation, and leaves nothing', async () => {
  const ctx = await setupTest();

  const kernel = createKernelTestTarget({
    imports: [() => Promise.reject(new Error('a rule names an action that is not there'))],
  });

  const outcome = await runImport(ctx.options, [], kernel.target);

  expect({ outcome, left: existsSync(ctx.options.targetPath) }).toMatchObject({
    outcome: {
      kind: 'refused',
      code: 'staging-failed',
      detail: expect.stringContaining('a rule names an action that is not there'),
    },
    left: false,
  });
});

test('it leaves a definition the policy asks about pending, with its question open after a start', async () => {
  const ctx = await setupTest();

  const planting = {
    name: 'synthetic',
    tables: [],
    check: () => Promise.resolve([]),
    run: () => Promise.resolve({ counts: {}, excluded: [], accounted: {} }),
    convert: async (_source: unknown, session: ConversionSession) => {
      const asked = await session.act('assistant', 'garden.plant', { bed: 'north' });

      invariant(asked.kind === 'asked', `the policy asks before planting, got ${asked.kind}`);

      return {
        applied: [],
        pending: [{ what: 'synthetic definition', detail: asked.questionShortID }],
        unrepresentable: [],
      };
    },
    verify: () => Promise.resolve([]),
  };

  const outcome = await runImport(ctx.options, [planting], ctx.target);
  const opened = await ctx.startImported();

  const owner = opened.host.actors.get('owner');

  invariant(owner !== undefined, 'the import kept an owner');

  const open = await opened.host
    .capability(owner, ['kernel.questions'])
    .actByName('kernel.questions', { state: 'open' });

  invariant(outcome.kind === 'imported', 'the import finished');
  invariant(open.kind === 'done', 'the questions read');

  const questions = z.array(z.object({ shortID: z.string() })).parse(open.value);

  const pendingShortIDs = outcome.manifest.conversions['synthetic']?.pending.map(
    (item) => item.detail,
  );

  const openShortIDs: unknown = questions.map((question) => question.shortID);

  expect(openShortIDs).toStrictEqual(pendingShortIDs);
});

test('it lets an importer decline the question of its own act, which then stays closed after a start', async () => {
  const ctx = await setupTest();

  const planting = {
    name: 'synthetic',
    tables: [],
    check: () => Promise.resolve([]),
    run: () => Promise.resolve({ counts: {}, excluded: [], accounted: {} }),
    convert: async (_source: unknown, session: ConversionSession) => {
      await session.act('assistant', 'garden.plant', { bed: 'north' });

      const listed = await session.act('owner', 'kernel.questions', { state: 'open' });

      invariant(listed.kind === 'done', 'the owner lists the questions');

      const description = z.object({ version: z.string() });
      const questions = z.array(z.object({ id: z.string(), description }));
      const [question] = questions.parse(listed.value);

      const declined = await session.act('owner', 'kernel.answer', {
        questionID: question?.id,
        choice: 'reject',
        seenDescriptionVersion: question?.description.version,
      });

      return {
        applied: [{ what: 'synthetic definition', detail: JSON.stringify(declined) }],
        pending: [],
        unrepresentable: [],
      };
    },
    verify: () => Promise.resolve([]),
  };

  const outcome = await runImport(ctx.options, [planting], ctx.target);
  const opened = await ctx.startImported();

  const owner = opened.host.actors.get('owner');

  invariant(owner !== undefined, 'the import kept an owner');
  invariant(outcome.kind === 'imported', 'the import finished');

  const open = await opened.host
    .capability(owner, ['kernel.questions'])
    .actByName('kernel.questions', { state: 'open' });

  const [item] = outcome.manifest.conversions['synthetic']?.applied ?? [];
  const declined: unknown = JSON.parse(item?.detail ?? '{}');

  expect({ open, declined }).toMatchObject({
    open: { kind: 'done', value: [] },
    declined: { kind: 'done', value: { kind: 'answered' } },
  });
});
