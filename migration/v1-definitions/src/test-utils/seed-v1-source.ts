import type { Store } from '@heynixie/storage';
import type { V1Source } from '@heynixie/v1-import/extension';

export interface V1DefinitionsRows {
  readonly writtenSkills: readonly {
    readonly approvalID: string;
    readonly proposalID: string;
    readonly name: string;
    readonly skillHash: string;
    readonly state: string;
    readonly approvedAt: number;
    readonly updatedAt: number;
    readonly files: Readonly<Record<string, string>>;
  }[];
  readonly records: readonly {
    readonly sequence: number;
    readonly recordedAt: number;
    readonly kind: string;
    readonly payload: string;
  }[];

  // approved prompt overrides, with what became of each one's export
  readonly promptApprovals: readonly {
    readonly approvalID: string;
    readonly promptID: string;
    readonly state: 'current' | 'superseded';
    readonly exportState: 'none' | 'opened' | 'closed';
  }[];

  // each time v1 read the definitions folder, in order
  readonly seeds: readonly {
    readonly sourceKind: string;
    readonly revision: string;
    readonly contentHash: string;
  }[];
}

const v1Tables = [
  `CREATE TABLE written_skills (approval_id TEXT PRIMARY KEY, proposal_id TEXT, name TEXT, skill_hash TEXT,
    state TEXT, base_hash TEXT, base_origin TEXT, definitions_hash TEXT, definitions_origin TEXT,
    approved_at INTEGER, updated_at INTEGER)`,
  'CREATE TABLE skill_versions (skill_hash TEXT PRIMARY KEY, name TEXT, frontmatter TEXT, files TEXT)',
  'CREATE TABLE records (sequence INTEGER PRIMARY KEY, recorded_at INTEGER, kind TEXT, payload TEXT)',
  `CREATE TABLE prompt_approvals (approval_id TEXT PRIMARY KEY, proposal_id TEXT, prompt_id TEXT, thread TEXT,
    entry TEXT, files TEXT, state TEXT, approved_at INTEGER, updated_at INTEGER)`,
  'CREATE TABLE prompt_exports (approval_id TEXT PRIMARY KEY, state TEXT)',
  'CREATE TABLE definition_seeds (seed INTEGER PRIMARY KEY, source_kind TEXT, revision TEXT, content_hash TEXT)',
];

// A v1-shaped database holding only the tables and columns the definitions importer reads, filled
// from plain v1 data, behind the same read-only surface the general importer hands over.
export function seedV1Source(store: Store, data: V1DefinitionsRows): V1Source {
  store.transaction((sql) => {
    for (const statement of v1Tables) {
      sql.run(statement);
    }

    for (const skill of data.writtenSkills) {
      sql.run(
        'INSERT INTO written_skills (approval_id, proposal_id, name, skill_hash, state, approved_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        skill.approvalID,
        skill.proposalID,
        skill.name,
        skill.skillHash,
        skill.state,
        skill.approvedAt,
        skill.updatedAt,
      );

      sql.run(
        "INSERT OR IGNORE INTO skill_versions VALUES (?, ?, '{}', ?)",
        skill.skillHash,
        skill.name,
        JSON.stringify(skill.files),
      );
    }

    for (const record of data.records) {
      sql.run(
        'INSERT INTO records VALUES (?, ?, ?, ?)',
        record.sequence,
        record.recordedAt,
        record.kind,
        record.payload,
      );
    }

    for (const approval of data.promptApprovals) {
      sql.run(
        "INSERT INTO prompt_approvals (approval_id, proposal_id, prompt_id, entry, files, state) VALUES (?, ?, ?, '{}', '[]', ?)",
        approval.approvalID,
        `proposal-${approval.approvalID}`,
        approval.promptID,
        approval.state,
      );

      if (approval.exportState !== 'none') {
        sql.run(
          'INSERT INTO prompt_exports VALUES (?, ?)',
          approval.approvalID,
          approval.exportState,
        );
      }
    }

    for (const seed of data.seeds) {
      sql.run(
        'INSERT INTO definition_seeds (source_kind, revision, content_hash) VALUES (?, ?, ?)',
        seed.sourceKind,
        seed.revision,
        seed.contentHash,
      );
    }
  });

  return {
    head: { recordedAtMs: 0 },
    all: (text, ...params) => store.transaction((sql) => sql.all(text, ...params)),
    get: (text, ...params) => store.transaction((sql) => sql.get(text, ...params)),
    openSealed: () => Promise.resolve({ kind: 'missing' }),
  };
}
