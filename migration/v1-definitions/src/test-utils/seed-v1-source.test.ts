import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openSqliteStore } from '@heynixie/store-sqlite';
import invariant from 'tiny-invariant';
import { seedV1Source } from './seed-v1-source.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'seed-v1-definitions-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const opened = openSqliteStore(join(folder, 'v1.db'));

  invariant(opened.kind === 'opened', 'the v1 copy opens');

  onTestFinished(() => {
    opened.store.close();
  });

  return { store: opened.store };
}

test('it writes the written skill, record, prompt approval and seed rows and reads them back through the source', () => {
  const ctx = setupTest();

  const source = seedV1Source(ctx.store, {
    writtenSkills: [
      {
        approvalID: 'approval-1',
        proposalID: 'proposal-1',
        name: 'compost',
        skillHash: 'hash-1',
        state: 'in_force',
        approvedAt: 1000,
        updatedAt: 2000,
        files: { 'SKILL.md': 'Turn it.' },
      },
    ],
    records: [{ sequence: 1, recordedAt: 900, kind: 'skills.write_proposed', payload: '{}' }],
    promptApprovals: [
      { approvalID: 'prompt-1', promptID: 'session', state: 'current', exportState: 'none' },
      { approvalID: 'prompt-2', promptID: 'persona', state: 'superseded', exportState: 'closed' },
    ],
    seeds: [
      { sourceKind: 'path', revision: 'rev-1', contentHash: 'hash-a' },
      { sourceKind: 'git', revision: 'rev-2', contentHash: 'hash-b' },
    ],
  });

  expect({
    written: source.all(
      'SELECT approval_id, proposal_id, name, skill_hash, state, approved_at, updated_at FROM written_skills',
    ),
    versions: source.all('SELECT skill_hash, name, files FROM skill_versions'),
    records: source.all('SELECT sequence, recorded_at, kind, payload FROM records'),
    approvals: source.all(
      'SELECT approval_id, prompt_id, state FROM prompt_approvals ORDER BY approval_id',
    ),
    exports: source.all('SELECT approval_id, state FROM prompt_exports'),
    seeds: source.all('SELECT seed, source_kind, revision, content_hash FROM definition_seeds'),
  }).toStrictEqual({
    written: [
      {
        approval_id: 'approval-1',
        proposal_id: 'proposal-1',
        name: 'compost',
        skill_hash: 'hash-1',
        state: 'in_force',
        approved_at: 1000,
        updated_at: 2000,
      },
    ],
    versions: [{ skill_hash: 'hash-1', name: 'compost', files: '{"SKILL.md":"Turn it."}' }],
    records: [{ sequence: 1, recorded_at: 900, kind: 'skills.write_proposed', payload: '{}' }],
    approvals: [
      { approval_id: 'prompt-1', prompt_id: 'session', state: 'current' },
      { approval_id: 'prompt-2', prompt_id: 'persona', state: 'superseded' },
    ],
    exports: [{ approval_id: 'prompt-2', state: 'closed' }],
    seeds: [
      { seed: 1, source_kind: 'path', revision: 'rev-1', content_hash: 'hash-a' },
      { seed: 2, source_kind: 'git', revision: 'rev-2', content_hash: 'hash-b' },
    ],
  });
});
