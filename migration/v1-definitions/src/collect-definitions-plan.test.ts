import { expect, test } from 'bun:test';
import { collectDefinitionsPlan } from './collect-definitions-plan.ts';

test('#collectDefinitionsPlan imports a skill in force, and a retired one with no version in force', () => {
  const plan = collectDefinitionsPlan(
    {
      writtenSkills: [
        {
          approval_id: 'approval-1',
          proposal_id: 'proposal-1',
          name: 'compost',
          skill_hash: '6731d8381d8dea0fcb1b7e7cab2d137769ac35e85ae6d252fae30691aa0ed8b1',
          state: 'in_force',
          approved_at: 1000,
          updated_at: 1000,
          files: JSON.stringify({
            'SKILL.md': '---\nname: compost\ndescription: Turns the heap.\n---\nTurn it weekly.\n',
          }),
        },
        {
          approval_id: 'approval-2',
          proposal_id: 'proposal-2',
          name: 'mulch',
          skill_hash: 'f57efd656649bbe7eff7c86beb4596ba027ea4a43389667c6b5f2c9a3877673f',
          state: 'retired',
          approved_at: 2000,
          updated_at: 3000,
          files: JSON.stringify({
            'SKILL.md':
              '---\nname: mulch\ndescription: Covers the beds.\n---\nSpread it in autumn.\n',
          }),
        },
      ],
      recordSequences: new Map([['approval-1', [4, 5]]]),
      retiredByAssistant: new Set(['approval-2']),
      promptApprovals: [],
      lastSeed: null,
      tableRowCounts: new Map([['written_skills', 2]]),
    },
    { kind: 'absent' },
  );

  expect(plan).toStrictEqual({
    stoodInFor: [],
    uncovered: [],
    skills: [
      {
        name: 'compost',
        version: '6731d8381d8dea0fcb1b7e7cab2d137769ac35e85ae6d252fae30691aa0ed8b1',
        files: {
          'SKILL.md': '---\nname: compost\ndescription: Turns the heap.\n---\nTurn it weekly.\n',
        },
        writtenAtMs: 1000,
        retiredAtMs: null,
        isUndone: false,
        sourceSequences: [4, 5],
      },
      {
        name: 'mulch',
        version: 'f57efd656649bbe7eff7c86beb4596ba027ea4a43389667c6b5f2c9a3877673f',
        files: {
          'SKILL.md':
            '---\nname: mulch\ndescription: Covers the beds.\n---\nSpread it in autumn.\n',
        },
        writtenAtMs: 2000,
        retiredAtMs: 3000,
        isUndone: false,
        sourceSequences: [],
      },
    ],
    refusals: [],
    excluded: [],
    accounted: {
      written_skills: { kind: 'rows', imported: 2, skipped: 0, pending: 0, unrepresentable: 0 },
    },
  });
});

test('#collectDefinitionsPlan leaves out superseded, adopted and older retired versions, and the derived tables', () => {
  const plan = collectDefinitionsPlan(
    {
      writtenSkills: [
        {
          approval_id: 'approval-1',
          proposal_id: 'proposal-1',
          name: 'compost',
          skill_hash: 'older',
          state: 'superseded',
          approved_at: 500,
          updated_at: 1000,
          files: '{}',
        },
        {
          approval_id: 'approval-2',
          proposal_id: 'proposal-2',
          name: 'compost',
          skill_hash: '6731d8381d8dea0fcb1b7e7cab2d137769ac35e85ae6d252fae30691aa0ed8b1',
          state: 'in_force',
          approved_at: 1000,
          updated_at: 1000,
          files: JSON.stringify({
            'SKILL.md': '---\nname: compost\ndescription: Turns the heap.\n---\nTurn it weekly.\n',
          }),
        },
        {
          approval_id: 'approval-3',
          proposal_id: 'proposal-3',
          name: 'compost',
          skill_hash: 'retired',
          state: 'retired',
          approved_at: 100,
          updated_at: 2000,
          files: '{}',
        },
        {
          approval_id: 'approval-4',
          proposal_id: 'proposal-4',
          name: 'hedges',
          skill_hash: 'adopted',
          state: 'adopted',
          approved_at: 100,
          updated_at: 200,
          files: '{}',
        },
      ],
      recordSequences: new Map(),
      retiredByAssistant: new Set(),
      promptApprovals: [],
      lastSeed: { sourceKind: 'path', revision: 'rev-3', contentHash: 'hash-3' },
      tableRowCounts: new Map([
        ['written_skills', 4],
        ['definition_seeds', 3],
      ]),
    },
    { kind: 'read', path: '/defs', contentHashes: ['hash-3'], files: new Map() },
  );

  expect(plan).toStrictEqual({
    stoodInFor: [],
    uncovered: [],
    skills: [
      expect.objectContaining({
        name: 'compost',
        version: '6731d8381d8dea0fcb1b7e7cab2d137769ac35e85ae6d252fae30691aa0ed8b1',
        retiredAtMs: null,
      }),
    ],
    refusals: [],
    excluded: [
      {
        table: 'written_skills',
        rows: 3,
        reason:
          'adopted skills, which the definitions folder holds, and superseded or older retired versions, which history keeps',
      },
      {
        table: 'definition_seeds',
        rows: 3,
        reason: 'v1 reads of the definitions folder, which the import checks the folder against',
      },
    ],
    accounted: {
      written_skills: { kind: 'rows', imported: 1, skipped: 3, pending: 0, unrepresentable: 0 },
      definition_seeds: { kind: 'rows', imported: 0, skipped: 3, pending: 0, unrepresentable: 0 },
    },
  });
});

test.each([
  [
    'files that no longer hash to the recorded version',
    'f57efd656649bbe7eff7c86beb4596ba027ea4a43389667c6b5f2c9a3877673f',
    JSON.stringify({
      'SKILL.md': '---\nname: compost\ndescription: Turns the heap.\n---\nTurn it weekly.\n',
    }),
    'written-skill-damaged',
  ],
  [
    'files that are not a JSON object of texts',
    '6731d8381d8dea0fcb1b7e7cab2d137769ac35e85ae6d252fae30691aa0ed8b1',
    '["SKILL.md"]',
    'written-skill-unreadable',
  ],
  [
    'files that are not JSON',
    '6731d8381d8dea0fcb1b7e7cab2d137769ac35e85ae6d252fae30691aa0ed8b1',
    '{',
    'written-skill-unreadable',
  ],
  [
    'a skill that fails the skill checks',
    '6731d8381d8dea0fcb1b7e7cab2d137769ac35e85ae6d252fae30691aa0ed8b1',
    JSON.stringify({ 'SKILL.md': 'Turn it weekly.\n' }),
    'written-skill-unreadable',
  ],
  [
    'an escaped hidden character that shows once its header is written again',
    'f45381be2a19011321262854f59fe02f01e06a29d1d37ec6bd300c161e8f667e',
    JSON.stringify({
      'SKILL.md':
        '---\nname: compost\ndescription: Turns the heap.\n"covered-tools": [time.now]\nmetadata:\n  a: "q\\u200Bz"\n---\nTurn it weekly.\n',
    }),
    'written-skill-unreadable',
  ],
])('#collectDefinitionsPlan refuses a written skill with %s', (_case, skillHash, files, code) => {
  const plan = collectDefinitionsPlan(
    {
      writtenSkills: [
        {
          approval_id: 'approval-1',
          proposal_id: 'proposal-1',
          name: 'compost',
          skill_hash: skillHash,
          state: 'in_force',
          approved_at: 1000,
          updated_at: 1000,
          files,
        },
      ],
      recordSequences: new Map(),
      retiredByAssistant: new Set(),
      promptApprovals: [],
      lastSeed: null,
      tableRowCounts: new Map([['written_skills', 1]]),
    },
    { kind: 'absent' },
  );

  expect(plan.refusals).toStrictEqual([{ code, detail: expect.stringContaining('compost') }]);
});

test.each([
  ['v1 never seeded and the import has no folder', null, { kind: 'absent' }, []],
  [
    'the folder holds the files v1 last seeded',
    { sourceKind: 'git', revision: 'rev-2', contentHash: 'hash-2' },
    { kind: 'read', path: '/defs', contentHashes: ['hash-1', 'hash-2'], files: new Map() },
    [],
  ],
  [
    'the folder differs from the files v1 last seeded',
    { sourceKind: 'git', revision: 'rev-2', contentHash: 'hash-2' },
    { kind: 'read', path: '/defs', contentHashes: ['hash-9'], files: new Map() },
    ['definitions-folder-differs'],
  ],
  [
    'v1 seeded but the import has no folder',
    { sourceKind: 'path', revision: 'hash-2', contentHash: 'hash-2' },
    { kind: 'absent' },
    ['definitions-folder-missing'],
  ],
  [
    'the folder cannot be read',
    { sourceKind: 'path', revision: 'hash-2', contentHash: 'hash-2' },
    { kind: 'unreadable', path: '/defs', reason: 'no such folder' },
    ['definitions-folder-unreadable'],
  ],
  [
    'v1 never seeded but the import has a folder',
    null,
    { kind: 'read', path: '/defs', contentHashes: ['hash-2'], files: new Map() },
    ['definitions-not-in-v1'],
  ],
] as const)(
  '#collectDefinitionsPlan checks the folder when %s',
  (_case, lastSeed, folder, codes) => {
    const plan = collectDefinitionsPlan(
      {
        writtenSkills: [],
        recordSequences: new Map(),
        retiredByAssistant: new Set(),
        promptApprovals: [],
        lastSeed,
        tableRowCounts: new Map(),
      },
      folder,
    );

    expect(plan.refusals.map((refusal) => refusal.code)).toStrictEqual([...codes]);
  },
);

test('#collectDefinitionsPlan tells how to put back a folder that differs from the last seed', () => {
  const plan = collectDefinitionsPlan(
    {
      writtenSkills: [],
      recordSequences: new Map(),
      retiredByAssistant: new Set(),
      promptApprovals: [],
      lastSeed: { sourceKind: 'git', revision: 'rev-2', contentHash: 'hash-2' },
      tableRowCounts: new Map(),
    },
    { kind: 'read', path: '/defs', contentHashes: ['hash-9'], files: new Map() },
  );

  expect(plan.refusals).toStrictEqual([
    {
      code: 'definitions-folder-differs',
      detail:
        'v1 last ran the definitions of git revision rev-2, whose files hash to hash-2, but the definitions files in /defs hash to hash-9. Put the folder back to that revision and import again, such as with git checkout rev-2 for a git source. To keep the changes, start v1 once on the changed folder so it seeds them, stop it, and import again.',
    },
  ]);
});

test('#collectDefinitionsPlan reports each approved override by what became of its export', () => {
  const plan = collectDefinitionsPlan(
    {
      writtenSkills: [],
      recordSequences: new Map(),
      retiredByAssistant: new Set(),
      promptApprovals: [
        { promptID: 'persona', state: 'superseded', exportState: 'closed' },
        { promptID: 'session', state: 'current', exportState: 'none' },
        { promptID: 'memory', state: 'current', exportState: 'none' },
        { promptID: 'persona', state: 'current', exportState: 'closed' },
        { promptID: 'reminders', state: 'current', exportState: 'opened' },
      ],
      lastSeed: null,
      tableRowCounts: new Map([
        ['prompt_approvals', 5],
        ['prompt_exports', 3],
      ]),
    },
    { kind: 'absent' },
  );

  expect(plan.excluded).toStrictEqual([
    {
      table: 'prompt_approvals',
      rows: 1,
      reason: 'approvals that a later approval of the same prompt replaced: persona',
    },
    {
      table: 'prompt_approvals',
      rows: 2,
      reason: 'approved overrides v1 never exported, so never ran: session, memory',
    },
    {
      table: 'prompt_approvals',
      rows: 1,
      reason: 'approved overrides whose export closed without a merge, so never ran: persona',
    },
    {
      table: 'prompt_approvals',
      rows: 1,
      reason:
        'approved overrides whose export is open; one ran only if it merged and v1 seeded it, and the definitions folder check covers that: reminders',
    },
    {
      table: 'prompt_exports',
      rows: 3,
      reason: 'the Git export of prompt overrides, which v2 does not run',
    },
  ]);
});

test("#collectDefinitionsPlan gives a written skill's covered tools their names of this release, and names each one that is gone", () => {
  const plan = collectDefinitionsPlan(
    {
      writtenSkills: [
        {
          approval_id: 'approval-1',
          proposal_id: 'proposal-1',
          name: 'ledger',
          skill_hash: '853e638e9ac5b785a8e3ae7f1b9d5210c1222561edd8787f492596e0f50d5e9d',
          state: 'in_force',
          approved_at: 1000,
          updated_at: 1000,
          files: JSON.stringify({
            'SKILL.md':
              '---\nname: ledger\ndescription: Keeps the ledger.\ncovered-tools: [notebook.write, wallet.pay]\n---\nAdd it up.\n',
          }),
        },
      ],
      recordSequences: new Map(),
      retiredByAssistant: new Set(),
      promptApprovals: [],
      lastSeed: null,
      tableRowCounts: new Map([['written_skills', 1]]),
    },
    { kind: 'absent' },
  );

  expect({
    refusals: plan.refusals,
    files: plan.skills.map((skill) => skill.files),
    uncovered: plan.uncovered,
  }).toStrictEqual({
    refusals: [],
    files: [
      {
        'SKILL.md':
          '---\nname: ledger\ndescription: Keeps the ledger.\ncovered-tools: [notebook_write]\n---\nAdd it up.\n',
      },
    ],
    uncovered: [
      {
        what: 'skill ledger covered tool wallet.pay',
        detail: 'this release has no tool for it, so the skill shows before no call of it',
      },
    ],
  });
});

test('#collectDefinitionsPlan refuses a source whose written skill has no files row', () => {
  const plan = collectDefinitionsPlan(
    {
      writtenSkills: [
        {
          approval_id: 'approval-1',
          proposal_id: 'proposal-1',
          name: 'compost',
          skill_hash: '6731d8381d8dea0fcb1b7e7cab2d137769ac35e85ae6d252fae30691aa0ed8b1',
          state: 'in_force',
          approved_at: 1000,
          updated_at: 1000,
          files: null,
        },
      ],
      recordSequences: new Map(),
      retiredByAssistant: new Set(),
      promptApprovals: [],
      lastSeed: null,
      tableRowCounts: new Map([['written_skills', 1]]),
    },
    { kind: 'absent' },
  );

  expect({ skills: plan.skills, refusals: plan.refusals }).toStrictEqual({
    skills: [],
    refusals: [
      {
        code: 'source-damaged',
        detail:
          'v1 holds no files for a version of the written skill compost. Restore the v1 data from a backup taken by v1, and import again.',
      },
    ],
  });
});
