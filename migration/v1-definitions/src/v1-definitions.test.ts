import { expect, onTestFinished, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { EVENTS_OWNER, openEventLog, openLocalKeyRing } from '@heynixie/events';
import type { KeyRing } from '@heynixie/events';
import { importEvents } from '@heynixie/events/import';
import { instructions } from '@heynixie/instructions';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { skills } from '@heynixie/skills';
import type { Store } from '@heynixie/storage';
import { createTestStore } from '@heynixie/storage/test-utils';
import { runImport } from '@heynixie/v1-import';
import type { ImportTarget } from '@heynixie/v1-import';
import type { FeatureImporter, StagedStore } from '@heynixie/v1-import/extension';
import {
  buildV1Record,
  createKernelTestTarget,
  createNoFiles,
  createTestTarget,
  createV1Source,
  createV1TestSource,
  openTargetStore,
} from '@heynixie/v1-import/test-utils';
import invariant from 'tiny-invariant';
import { buildV1ContentHash } from './build-v1-content-hash.ts';
import { buildTestSession } from './test-utils/build-test-session.ts';
import { buildV1DefinitionsSQL } from './test-utils/build-v1-definitions-sql.ts';
import type { V1DefinitionsRows } from './test-utils/build-v1-definitions-sql.ts';
import { v1Definitions } from './v1-definitions.ts';

async function setupTest(
  rows: V1DefinitionsRows,
  approvedSequences: readonly number[],
  retiredApprovals: readonly string[] = [],
) {
  // The records of the assistant's retirements come after those of the approvals.
  const retirements = retiredApprovals.map((approvalID, index) => ({
    sequence: approvedSequences.length + 1 + index,
    approvalID,
  }));

  const recordSequences = [...approvedSequences, ...retirements.map((entry) => entry.sequence)];
  const folder = mkdtempSync(join(tmpdir(), 'v1-definitions-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const opened = createV1TestSource({
    records: [
      ...approvedSequences.map((sequence) =>
        buildV1Record({
          sequence,
          kind: 'skills.write_approved',
          payload: JSON.stringify({ proposalID: 'proposal-1', approvalID: 'approval-1' }),
        }),
      ),
      ...retirements.map((entry) =>
        buildV1Record({
          sequence: entry.sequence,
          kind: 'skills.retired',
          payload: JSON.stringify({ approvalID: entry.approvalID }),
        }),
      ),
    ],
    extraSQL: buildV1DefinitionsSQL(rows),
  });

  onTestFinished(() => {
    opened.close();
  });

  const store = await createTestStore([EVENTS_OWNER]);

  const key = crypto.getRandomValues(new Uint8Array(32));

  const log = openEventLog({
    keyRing: openLocalKeyRing(key),
    ids: { uuid: () => crypto.randomUUID() },
    projections: [],
    inMemory: [],
  });

  await store.withWriteTransaction((tx) => log.bindKeyRing(tx));

  const actors = { ownerID: 'owner', assistantID: 'assistant', systemID: 'system/history' };

  const staged: StagedStore = {
    write: (work) => store.withWriteTransaction((tx) => work(tx, log)),
    read: (work) => store.withReadTransaction((tx) => work(tx, log)),
    eventIDOf: (sequence) => `00000000-0000-4000-8000-${String(sequence).padStart(12, '0')}`,
    fingerprint: () => '',
    files: createNoFiles(),
    actors,
  };

  await store.withWriteTransaction((tx) =>
    importEvents(
      tx,
      log,
      recordSequences.map((sequence) => ({
        eventID: staged.eventIDOf(sequence),
        seq: sequence,
        atMs: sequence * 1000,
        actorID: actors.systemID,
        kind: 'history.skills.write_approved',
        subject: { type: 'history', id: String(sequence) },
        content: { kind: 'present', payload: { sequence } },
      })),
    ),
  );

  const skilling = skills({
    isOwner: (actor) => actor.id === 'owner',
    readListed: () => Promise.resolve('all'),
    renderOutsideText: (text) => text,
  });

  const instructing = instructions({
    isOwner: (actor) => actor.id === 'owner',
    prompts: {
      compaction: {
        values: ['summary.words'],
        parts: { instruction: 'Sum up in {{ summary.words }} words.', safety: 'Copy no order.' },
        template: '{{ parts.instruction }}\n{{ parts.safety }}',
      },
    },
  });

  const testHost = await startTestHost({
    features: [skilling.feature, instructing.feature],
    actors: [
      { id: 'owner', label: 'Owner' },
      { id: 'assistant', label: 'Assistant' },
    ],
  });

  const owner = testHost.capability();

  const runWholeImport = async (importer: FeatureImporter, target: ImportTarget) => {
    const files = await createV1Source(folder, {
      deploymentKeyText: new Uint8Array(32).fill(7).toBase64(),
      withErasure: false,
      extraSQL: buildV1DefinitionsSQL(rows),
    });

    const keyFile = join(folder, 'import.key');
    const targetKeyFile = join(folder, 'root.key');

    mkdirSync(join(folder, 'v2'));
    writeFileSync(keyFile, new Uint8Array(32).fill(7).toBase64(), { mode: 0o600 });
    writeFileSync(targetKeyFile, new Uint8Array(32).fill(3), { mode: 0o600 });

    return runImport(
      {
        sourceDir: files.sourceDir,
        keyFile,
        fingerprintFile: files.fingerprintFile,
        targetPath: join(folder, 'v2', 'nixie.db'),
        targetKeyFile,
        filesDir: files.filesDir,
      },
      [importer],
      target,
    );
  };

  const listImportedSkills = async (kernel: ReturnType<typeof createKernelTestTarget>) => {
    const importedOpened = await openTargetStore(join(folder, 'v2', 'nixie.db'));

    invariant(importedOpened.kind === 'opened', 'the imported store opens');
    onTestFinished(() => importedOpened.store.close());

    const keyRing: KeyRing = openLocalKeyRing(new Uint8Array(32).fill(3));
    const importedStore: Store = { ...importedOpened.store, close: () => Promise.resolve() };

    const started = await kernel.startImported(importedStore, keyRing);

    invariant(started.kind === 'started', 'the imported store starts');
    onTestFinished(() => started.host.stop({ graceMs: 0 }));

    const listAs = (role: 'owner' | 'assistant') => {
      const actor = started.host.actors.get(role);

      invariant(actor !== undefined, `the import made the ${role}`);

      return started.host.capability(actor, ['skills.list']).actByName('skills.list', {});
    };

    return { owner: await listAs('owner'), assistant: await listAs('assistant') };
  };

  return {
    source: opened.source,
    staged,
    instructing,
    owner,
    definitionsDir: join(folder, 'definitions'),
    session: buildTestSession({
      owner,
      assistant: testHost.host.capability({ id: 'assistant', label: 'Assistant' }, [
        'skills.write',
      ]),
    }),

    // Runs the whole import of a v1 copy on disk that holds the same definitions rows.
    importWith: (importer: FeatureImporter) => runWholeImport(importer, createTestTarget()),

    // Runs the whole import on the real kernel with the skills and instructions features, then
    // starts the imported store and lists the skills each role sees.
    importOnKernel: async (importer: FeatureImporter) => {
      const kernel = createKernelTestTarget({
        build: (installed) => ({
          features: [
            skills({
              isOwner: (actor) => actor.id === installed.owner.id,
              readListed: () => Promise.resolve('all'),
              renderOutsideText: (text) => text,
            }).feature,
            instructions({ isOwner: (actor) => actor.id === installed.owner.id }).feature,
          ],
          services: [],
        }),
      });

      const outcome = await runWholeImport(importer, kernel.target);
      const listed = await listImportedSkills(kernel);

      return { outcome, listed };
    },

    // Writes the owner's definitions folder, as the owner hands it to the import.
    writeDefinitions: (files: Readonly<Record<string, string>>) => {
      for (const [path, text] of Object.entries(files)) {
        const file = join(folder, 'definitions', path);

        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, text);
      }
    },
  };
}

test("it imports v1's written skills into the assistant's layer, a retired one retired, and verify reads them back", async () => {
  const ctx = await setupTest(
    {
      writtenSkills: [
        {
          approvalID: 'approval-1',
          proposalID: 'proposal-1',
          name: 'compost',
          skillHash: '6731d8381d8dea0fcb1b7e7cab2d137769ac35e85ae6d252fae30691aa0ed8b1',
          state: 'in_force',
          approvedAt: 1000,
          updatedAt: 1000,
          files: {
            'SKILL.md': '---\nname: compost\ndescription: Turns the heap.\n---\nTurn it weekly.\n',
          },
        },
        {
          approvalID: 'approval-2',
          proposalID: 'proposal-2',
          name: 'mulch',
          skillHash: 'f57efd656649bbe7eff7c86beb4596ba027ea4a43389667c6b5f2c9a3877673f',
          state: 'retired',
          approvedAt: 2000,
          updatedAt: 3000,
          files: {
            'SKILL.md':
              '---\nname: mulch\ndescription: Covers the beds.\n---\nSpread it in autumn.\n',
          },
        },
      ],
      promptApprovals: [],
      seeds: [],
    },
    [1, 2],
  );

  const importer = v1Definitions({ definitionsDir: null });

  const refusals = await importer.check(ctx.source);
  const report = await importer.run(ctx.source, ctx.staged);
  const mismatches = await importer.verify(ctx.source, ctx.staged);

  expect({ refusals, counts: report.counts, mismatches }).toStrictEqual({
    refusals: [],
    counts: { writtenSkills: 1, retiredSkills: 1 },
    mismatches: [],
  });
});

test.each([
  ['the assistant, when the assistant retired it', ['approval-1'], 'assistant'],
  ['the owner, when the undo of the owner retired it', [], 'owner'],
])('it imports a retired skill as retired by %s', async (_case, retiredApprovals, actorID) => {
  const ctx = await setupTest(
    {
      writtenSkills: [
        {
          approvalID: 'approval-1',
          proposalID: 'proposal-1',
          name: 'mulch',
          skillHash: 'f57efd656649bbe7eff7c86beb4596ba027ea4a43389667c6b5f2c9a3877673f',
          state: 'retired',
          approvedAt: 2000,
          updatedAt: 3000,
          files: {
            'SKILL.md':
              '---\nname: mulch\ndescription: Covers the beds.\n---\nSpread it in autumn.\n',
          },
        },
      ],
      promptApprovals: [],
      seeds: [],
    },
    [1],
    retiredApprovals,
  );

  await v1Definitions({ definitionsDir: null }).run(ctx.source, ctx.staged);

  const events = await ctx.staged.read((tx, log) => log.read(tx, { afterSeq: 0, limit: 50 }));

  const written = events.filter((event) => event.kind.startsWith('skills.'));

  expect(written.map((event) => [event.kind, event.actorID])).toStrictEqual([
    ['skills.skill-written', 'assistant'],
    ['skills.skill-retired', actorID],
  ]);
});

test('it reports each planned written skill the staged store lacks', async () => {
  const ctx = await setupTest(
    {
      writtenSkills: [
        {
          approvalID: 'approval-1',
          proposalID: 'proposal-1',
          name: 'compost',
          skillHash: '6731d8381d8dea0fcb1b7e7cab2d137769ac35e85ae6d252fae30691aa0ed8b1',
          state: 'in_force',
          approvedAt: 1000,
          updatedAt: 1000,
          files: {
            'SKILL.md': '---\nname: compost\ndescription: Turns the heap.\n---\nTurn it weekly.\n',
          },
        },
      ],
      promptApprovals: [],
      seeds: [],
    },
    [],
  );

  const mismatches = await v1Definitions({ definitionsDir: null }).verify(ctx.source, ctx.staged);

  expect(mismatches).toStrictEqual([
    {
      what: 'skill compost',
      detail:
        'expected version 6731d8381d8dea0fcb1b7e7cab2d137769ac35e85ae6d252fae30691aa0ed8b1 active, found no row',
    },
  ]);
});

test('it refuses a written skill whose files no longer match its version, before any write', async () => {
  const ctx = await setupTest(
    {
      writtenSkills: [
        {
          approvalID: 'approval-1',
          proposalID: 'proposal-1',
          name: 'compost',
          skillHash: 'f57efd656649bbe7eff7c86beb4596ba027ea4a43389667c6b5f2c9a3877673f',
          state: 'in_force',
          approvedAt: 1000,
          updatedAt: 1000,
          files: {
            'SKILL.md': '---\nname: compost\ndescription: Turns the heap.\n---\nTurn it weekly.\n',
          },
        },
      ],
      promptApprovals: [],
      seeds: [],
    },
    [],
  );

  const refusals = await v1Definitions({ definitionsDir: null }).check(ctx.source);

  expect(refusals).toStrictEqual([
    {
      code: 'written-skill-damaged',
      detail:
        'the files of the written skill compost no longer hash to its recorded version. Restore the v1 data from a backup taken by v1, and import again.',
    },
  ]);
});

test('it checks the definitions folder against the seed v1 ran last', async () => {
  const ctx = await setupTest(
    {
      writtenSkills: [],
      promptApprovals: [],
      seeds: [
        {
          sourceKind: 'path',
          revision: '7b1749f92bd7fe55ab98278e60c223b274a390774e6fa440644b87f08e6cd545',
          contentHash: '7b1749f92bd7fe55ab98278e60c223b274a390774e6fa440644b87f08e6cd545',
        },
        {
          sourceKind: 'path',
          revision: '1005aa8b175865a5dd17a9babba6e01b1c085d629b56a9902e73feeff4733207',
          contentHash: '1005aa8b175865a5dd17a9babba6e01b1c085d629b56a9902e73feeff4733207',
        },
      ],
    },
    [],
  );

  ctx.writeDefinitions({ 'nixie.yaml': 'format: 4\n', 'persona.md': '# Persona\n' });

  const refusals = await v1Definitions({ definitionsDir: ctx.definitionsDir }).check(ctx.source);

  expect(refusals).toStrictEqual([]);
});

test("it converts the owner's persona, session override and listed skill through v2's operations, and reports what v2 can't hold", async () => {
  const ctx = await setupTest({ writtenSkills: [], promptApprovals: [], seeds: [] }, []);

  ctx.writeDefinitions({
    'nixie.yaml':
      'format: 4\nskills: [garden, weather:forecast]\nprompts:\n  session:\n    output: prompts/output.md\n  compaction:\n    instruction: prompts/summary.md\n    summary: prompts/summary.md\n',
    'persona.md': 'You are Wren, a calm helper.\n',
    'prompts/output.md': 'Reply to {{ owner.name }} in one short paragraph.\n',
    'prompts/summary.md': 'Sum up in {{ summary.words }} short words.\n',
    'skills/garden/SKILL.md':
      '---\nname: garden\ndescription: Plans a bed.\ncovered-tools: [notebook.write, wallet.pay]\n---\nWater.\n',
    'skills/orchard/SKILL.md': '---\nname: orchard\ndescription: Prunes trees.\n---\nPrune.\n',
  });

  const report = await v1Definitions({ definitionsDir: ctx.definitionsDir }).convert?.(
    ctx.source,
    ctx.session,
  );

  const listed = await ctx.owner.act('skills.list', {});

  const rendered = ctx.instructing.renderSession({
    owner: { name: 'Robin' },
    features: [],
  });

  const summary = ctx.instructing.render('compaction', { 'summary.words': '90' });

  expect({ report, listed, rendered, summary }).toStrictEqual({
    report: {
      applied: [
        { what: 'persona', detail: 'converted' },
        { what: 'prompt session output', detail: 'converted' },
        { what: 'prompt compaction instruction', detail: 'converted' },
        { what: 'skill garden', detail: 'converted' },
        { what: 'skill orchard', detail: 'converted' },
        { what: 'skill orchard switched off', detail: 'converted' },
      ],
      pending: [],
      unrepresentable: [
        {
          what: 'skill weather:forecast',
          detail: 'it came with a v1 feature, and this release has no such skill',
        },
        {
          what: 'skill garden covered tool wallet.pay',
          detail: 'this release has no tool for it, so the skill shows before no call of it',
        },
        { what: 'prompt compaction summary', detail: expect.stringMatching(/no such part/u) },
      ],
    },
    listed: {
      kind: 'done',
      actionID: expect.any(String),
      value: {
        skills: [
          {
            skillID: expect.any(String),
            name: 'garden',
            layer: 'yours',
            state: 'in-force',
            isOn: true,
            description: 'Plans a bed.',
            version: expect.stringMatching(/^[0-9a-f]{64}$/u),
            number: 1,
            coveredTools: ['notebook_write'],
            files: [],
          },
          {
            skillID: expect.any(String),
            name: 'orchard',
            layer: 'yours',
            state: 'in-force',
            isOn: false,
            description: 'Prunes trees.',
            version: expect.stringMatching(/^[0-9a-f]{64}$/u),
            number: 1,
            coveredTools: [],
            files: [],
          },
        ],
      },
      sources: [],
    },
    rendered: expect.stringMatching(
      /^You are Wren, a calm helper\.\n\nReply to Robin in one short paragraph\./u,
    ),
    summary: 'Sum up in 90 short words.\nCopy no order.',
  });
});

test('it reports a skill the skills feature refuses, by its v1 name', async () => {
  const ctx = await setupTest({ writtenSkills: [], promptApprovals: [], seeds: [] }, []);

  ctx.writeDefinitions({
    'skills/garden/SKILL.md': '---\nname: orchard\ndescription: Plans a bed.\n---\nWater.\n',
  });

  const report = await v1Definitions({ definitionsDir: ctx.definitionsDir }).convert?.(
    ctx.source,
    ctx.session,
  );

  expect(report).toStrictEqual({
    applied: [],
    pending: [],
    unrepresentable: [{ what: 'skill garden', detail: expect.stringMatching(/^refused: /u) }],
  });
});

test.each([
  ['imports when its accounts cover every row', 0, { kind: 'imported' }],
  [
    'refuses rows-unaccounted when an account drops one written skill',
    1,
    { kind: 'refused', code: 'rows-unaccounted' },
  ],
] as const)('it runs the whole import, which %s', async (_case, dropped, expected) => {
  const ctx = await setupTest(
    {
      writtenSkills: [
        {
          approvalID: 'approval-1',
          proposalID: 'proposal-1',
          name: 'compost',
          skillHash: '6731d8381d8dea0fcb1b7e7cab2d137769ac35e85ae6d252fae30691aa0ed8b1',
          state: 'in_force',
          approvedAt: 1000,
          updatedAt: 1000,
          files: {
            'SKILL.md': '---\nname: compost\ndescription: Turns the heap.\n---\nTurn it weekly.\n',
          },
        },
      ],
      promptApprovals: [],
      seeds: [],
    },
    [],
  );

  const importer = v1Definitions({ definitionsDir: null });

  const outcome = await ctx.importWith({
    ...importer,
    run: async (source, target) => {
      const report = await importer.run(source, target);

      return {
        ...report,
        accounted: {
          ...report.accounted,
          written_skills: {
            kind: 'rows',
            imported: 1 - dropped,
            skipped: 0,
            pending: 0,
            unrepresentable: 0,
          },
        },
      };
    },
  });

  expect(outcome).toMatchObject(expected);
});

test('it refuses a source whose written skill has no files row, in check and in the whole import', async () => {
  const ctx = await setupTest(
    {
      writtenSkills: [
        {
          approvalID: 'approval-1',
          proposalID: 'proposal-1',
          name: 'compost',
          skillHash: '6731d8381d8dea0fcb1b7e7cab2d137769ac35e85ae6d252fae30691aa0ed8b1',
          state: 'in_force',
          approvedAt: 1000,
          updatedAt: 1000,
          files: null,
        },
      ],
      promptApprovals: [],
      seeds: [],
    },
    [],
  );

  const importer = v1Definitions({ definitionsDir: null });

  const refusals = await importer.check(ctx.source);
  const outcome = await ctx.importWith(importer);

  expect({ refusals, outcome }).toStrictEqual({
    refusals: [
      {
        code: 'source-damaged',
        detail:
          'v1 holds no files for a version of the written skill compost. Restore the v1 data from a backup taken by v1, and import again.',
      },
    ],
    outcome: expect.objectContaining({
      kind: 'refused',
      refusals: [expect.objectContaining({ code: 'source-damaged' })],
    }),
  });
});

test("it gives the assistant v1's written skill in place of the owner's converted skill of the same name, beside the owner's others", async () => {
  const definitions = {
    'nixie.yaml': 'format: 4\n',
    'skills/compost/SKILL.md':
      '---\nname: compost\ndescription: Turns the heap from the folder.\n---\nTurn it monthly.\n',
    'skills/orchard/SKILL.md':
      '---\nname: orchard\ndescription: Prunes the trees.\n---\nPrune in July.\n',
  };

  const contentHash = buildV1ContentHash(
    new Map(
      Object.entries(definitions).map(([path, text]) => [path, new TextEncoder().encode(text)]),
    ),
  );

  const ctx = await setupTest(
    {
      writtenSkills: [
        {
          approvalID: 'approval-1',
          proposalID: 'proposal-1',
          name: 'compost',
          skillHash: '6731d8381d8dea0fcb1b7e7cab2d137769ac35e85ae6d252fae30691aa0ed8b1',
          state: 'in_force',
          approvedAt: 1000,
          updatedAt: 1000,
          files: {
            'SKILL.md': '---\nname: compost\ndescription: Turns the heap.\n---\nTurn it weekly.\n',
          },
        },
      ],
      promptApprovals: [],
      seeds: [{ sourceKind: 'path', revision: contentHash, contentHash }],
    },
    [],
  );

  ctx.writeDefinitions(definitions);

  const imported = await ctx.importOnKernel(v1Definitions({ definitionsDir: ctx.definitionsDir }));

  const listed = {
    kind: 'done',
    value: {
      skills: [
        {
          name: 'compost',
          layer: 'assistant',
          state: 'in-force',
          description: 'Turns the heap.',
          version: '6731d8381d8dea0fcb1b7e7cab2d137769ac35e85ae6d252fae30691aa0ed8b1',
        },
        {
          name: 'compost',
          layer: 'yours',
          state: 'stood-in-for',
          description: 'Turns the heap from the folder.',
        },
        { name: 'orchard', layer: 'yours', state: 'in-force', isOn: true },
      ],
    },
  };

  expect({ kind: imported.outcome.kind, listed: imported.listed }).toMatchObject({
    kind: 'imported',
    listed: { owner: listed, assistant: listed },
  });
});
