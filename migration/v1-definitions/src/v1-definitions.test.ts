import { expect, onTestFinished, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { start } from '@heynixie/core';
import { stageImport } from '@heynixie/core/import';
import { manualClock } from '@heynixie/core/test-utils';
import { openLocalKeyRing } from '@heynixie/events';
import { importEvents } from '@heynixie/events/import';
import { skills } from '@heynixie/skills';
import type { Skill } from '@heynixie/skills';
import { openSqliteStore } from '@heynixie/store-sqlite';
import type { StagedStore } from '@heynixie/v1-import/extension';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { seedV1Source } from './test-utils/seed-v1-source.ts';
import type { V1DefinitionsRows } from './test-utils/seed-v1-source.ts';
import { v1Definitions } from './v1-definitions.ts';

function setupTest(data: V1DefinitionsRows, folderSkills: readonly Skill[]) {
  const folder = mkdtempSync(join(tmpdir(), 'v1-definitions-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const definitionsDir = join(folder, 'definitions');
  const v1Opened = openSqliteStore(join(folder, 'v1.db'));

  invariant(v1Opened.kind === 'opened', 'the v1 copy opens');

  onTestFinished(() => {
    v1Opened.store.close();
  });

  const source = seedV1Source(v1Opened.store, data);
  const dataPath = join(folder, 'nixie.db');
  const rootKey = crypto.getRandomValues(new Uint8Array(32));
  const buildFeatures = () => [skills({ skills: folderSkills, tools: [] })] as const;

  const actors = {
    ownerID: crypto.randomUUID(),
    assistantID: crypto.randomUUID(),
    systemID: 'system/history',
  };

  return {
    source,
    definitionsDir,

    // Writes the owner's definitions folder, as the owner hands it to the import.
    writeDefinitions: (files: Readonly<Record<string, string>>) => {
      mkdirSync(definitionsDir, { recursive: true });

      for (const [path, text] of Object.entries(files)) {
        writeFileSync(join(definitionsDir, path), text);
      }
    },

    // Stages a fresh store the way the general importer does, with a history event for each v1
    // record, then runs check, run and verify.
    importDefinitions: async (folderGiven: string | null) => {
      const opened = openSqliteStore(dataPath);

      invariant(opened.kind === 'opened', 'the target opens');

      const staged = stageImport({
        store: opened.store,
        keyRing: openLocalKeyRing(rootKey),
        features: buildFeatures(),
        clock: systemClock,
      });

      invariant(staged.kind === 'staged', 'the target stages');

      const target: StagedStore = {
        transaction: (work) => staged.transaction(work),
        eventIDOf: (sequence) => `00000000-0000-4000-8000-${String(sequence).padStart(12, '0')}`,
        actors,
      };

      staged.transaction((sql, log) => {
        staged.actor(sql, { actorID: actors.ownerID, role: 'owner' });
        staged.actor(sql, { actorID: actors.assistantID, role: 'assistant' });

        importEvents(
          sql,
          log,
          data.records.map((record) => ({
            eventID: target.eventIDOf(record.sequence),
            atMs: record.recordedAt,
            actorID: actors.systemID,
            kind: `history.${record.kind}`,
            subject: { type: 'history', id: String(record.sequence) },
            content: { kind: 'present', payload: { sequence: record.sequence } },
          })),
        );
      });

      const importer = v1Definitions({ definitionsDir: folderGiven });

      const refusals = await importer.check(source);
      const report = await importer.run(source, target);
      const mismatches = await importer.verify(source, target);

      staged.activate({ sourceFingerprint: 'synthetic', counts: report.counts });
      opened.store.close();

      return { refusals, report, mismatches };
    },

    // Starts the imported store with the skills feature, as the assistant's client.
    startSkills: async () => {
      const running = await start(async (scope) => ({
        store: await scope.open('store', () => {
          const opened = openSqliteStore(dataPath);

          invariant(opened.kind === 'opened', 'the imported store opens');

          return opened.store;
        }),
        keyRing: openLocalKeyRing(rootKey),
        features: buildFeatures(),
        policy: {
          'skills.list': () => ({ kind: 'allow' }),
          'skills.retire': () => ({ kind: 'allow' }),
        },
        clock: manualClock(10_000),
      }));

      invariant(running.kind === 'running', 'the imported store starts');
      onTestFinished(() => running.stop());

      const assistant = running.actors().find((actor) => actor.actorID === actors.assistantID);

      invariant(assistant !== undefined, 'the import made the assistant');

      return {
        assistant: running.client(assistant, ['skills.list', 'skills.retire']),
        readSkillEvents: (name: string) =>
          running.history({ subject: { type: 'skill', id: name } }).map((event) => ({
            kind: event.kind,
            references: event.references,
          })),
      };
    },
  };
}

test("it gives the imported store v1's written skill in place of the folder skill, and a retired one the assistant can restore", async () => {
  const ctx = setupTest(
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
      records: [
        {
          sequence: 1,
          recordedAt: 900,
          kind: 'skills.write_proposed',
          payload: '{"proposalID":"proposal-1"}',
        },
        {
          sequence: 2,
          recordedAt: 1000,
          kind: 'skills.write_approved',
          payload: '{"proposalID":"proposal-1","approvalID":"approval-1"}',
        },
      ],
      promptApprovals: [
        { approvalID: 'prompt-1', promptID: 'session', state: 'current', exportState: 'none' },
        { approvalID: 'prompt-2', promptID: 'persona', state: 'current', exportState: 'closed' },
      ],
      seeds: [
        {
          sourceKind: 'path',
          revision: '1005aa8b175865a5dd17a9babba6e01b1c085d629b56a9902e73feeff4733207',
          contentHash: '1005aa8b175865a5dd17a9babba6e01b1c085d629b56a9902e73feeff4733207',
        },
      ],
    },
    [
      {
        name: 'compost',
        description: 'Turns the heap from the folder.',
        version: 'folder-version',
        body: 'Turn it monthly.\n',
        files: new Map([['SKILL.md', 'folder text']]),
        coveredTools: [],
      },
    ],
  );

  ctx.writeDefinitions({ 'nixie.yaml': 'format: 4\n', 'persona.md': '# Persona\n' });

  const imported = await ctx.importDefinitions(ctx.definitionsDir);
  const host = await ctx.startSkills();
  const restored = await host.assistant.call('skills.retire', { name: 'mulch', retired: false });
  const listed = await host.assistant.call('skills.list', {});

  const compostEvents = host.readSkillEvents('compost');

  expect({ imported, restored, listed, compostEvents }).toStrictEqual({
    imported: {
      refusals: [],
      report: {
        counts: { writtenSkills: 1, retiredSkills: 1 },
        excluded: [
          {
            table: 'prompt_approvals',
            rows: 1,
            reason: 'approved overrides v1 never exported, so never ran: session',
          },
          {
            table: 'prompt_approvals',
            rows: 1,
            reason: 'approved overrides whose export closed without a merge, so never ran: persona',
          },
          {
            table: 'skill_versions',
            rows: 2,
            reason:
              'the files of every skill v1 saw; a written skill in force or retired is imported with its own files',
          },
          {
            table: 'definition_seeds',
            rows: 1,
            reason: 'v1 reads of the definitions folder, which v2 reads as it is',
          },
          {
            table: 'prompt_exports',
            rows: 1,
            reason: 'the Git export of prompt overrides, which v2 does not run',
          },
        ],
      },
      mismatches: [],
    },
    restored: { kind: 'done', value: { kind: 'restored', name: 'mulch' } },
    listed: {
      kind: 'done',
      value: {
        skills: [
          {
            name: 'compost',
            description: 'Turns the heap.',
            version: '6731d8381d8dea0fcb1b7e7cab2d137769ac35e85ae6d252fae30691aa0ed8b1',
            coveredTools: [],
            body: 'Turn it weekly.\n',
            files: [],
          },
          {
            name: 'mulch',
            description: 'Covers the beds.',
            version: 'f57efd656649bbe7eff7c86beb4596ba027ea4a43389667c6b5f2c9a3877673f',
            coveredTools: [],
            body: 'Spread it in autumn.\n',
            files: [],
          },
        ],
      },
    },
    compostEvents: [
      {
        kind: 'skills.written',
        references: [
          {
            role: 'copied-from',
            target: { type: 'event', id: '00000000-0000-4000-8000-000000000001' },
          },
          {
            role: 'copied-from',
            target: { type: 'event', id: '00000000-0000-4000-8000-000000000002' },
          },
        ],
      },
    ],
  });
});

test('it refuses a written skill whose files no longer match its version, before any write', async () => {
  const ctx = setupTest(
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
      records: [],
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

test('it refuses a definitions folder the owner changed after v1 last seeded it, before any write', async () => {
  const ctx = setupTest(
    {
      writtenSkills: [],
      records: [],
      promptApprovals: [],
      seeds: [
        {
          sourceKind: 'path',
          revision: '1005aa8b175865a5dd17a9babba6e01b1c085d629b56a9902e73feeff4733207',
          contentHash: '1005aa8b175865a5dd17a9babba6e01b1c085d629b56a9902e73feeff4733207',
        },
      ],
    },
    [],
  );

  ctx.writeDefinitions({
    'nixie.yaml': 'format: 4\n',
    'persona.md': '# Persona\nAnswer in one line.\n',
  });

  const refusals = await v1Definitions({ definitionsDir: ctx.definitionsDir }).check(ctx.source);

  expect(refusals).toStrictEqual([
    {
      code: 'definitions-folder-differs',
      detail: `v1 last ran the definitions of path revision 1005aa8b175865a5dd17a9babba6e01b1c085d629b56a9902e73feeff4733207, whose files hash to 1005aa8b175865a5dd17a9babba6e01b1c085d629b56a9902e73feeff4733207, but the definitions files in ${ctx.definitionsDir} hash to 7b1749f92bd7fe55ab98278e60c223b274a390774e6fa440644b87f08e6cd545. Put the folder back to that revision and import again, such as with git checkout 1005aa8b175865a5dd17a9babba6e01b1c085d629b56a9902e73feeff4733207 for a git source. To keep the changes, start v1 once on the changed folder so it seeds them, stop it, and import again.`,
    },
  ]);
});

test('it imports a v1 that never seeded definitions with no definitions folder', async () => {
  const ctx = setupTest({ writtenSkills: [], records: [], promptApprovals: [], seeds: [] }, []);

  const imported = await ctx.importDefinitions(null);

  expect(imported).toStrictEqual({
    refusals: [],
    report: { counts: { writtenSkills: 0, retiredSkills: 0 }, excluded: [] },
    mismatches: [],
  });
});

test('it checks the definitions folder against the seed v1 ran last', async () => {
  const ctx = setupTest(
    {
      writtenSkills: [],
      records: [],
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
