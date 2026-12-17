export interface V1DefinitionsRows {
  readonly writtenSkills: readonly {
    readonly approvalID: string;
    readonly proposalID: string;
    readonly name: string;
    readonly skillHash: string;
    readonly state: string;
    readonly approvedAt: number;
    readonly updatedAt: number;

    // null seeds the row with no skill_versions row for its hash
    readonly files: Readonly<Record<string, string>> | null;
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

// The v1 definitions tables, with only the columns the importer reads, and their rows, as SQL for
// a v1 test source.
export function buildV1DefinitionsSQL(rows: V1DefinitionsRows): readonly string[] {
  return [
    `CREATE TABLE written_skills (approval_id TEXT PRIMARY KEY, proposal_id TEXT, name TEXT, skill_hash TEXT,
      state TEXT, approved_at INTEGER, updated_at INTEGER)`,
    'CREATE TABLE skill_versions (skill_hash TEXT PRIMARY KEY, name TEXT, frontmatter TEXT, files TEXT)',
    `CREATE TABLE prompt_approvals (approval_id TEXT PRIMARY KEY, proposal_id TEXT, prompt_id TEXT,
      state TEXT)`,
    'CREATE TABLE prompt_exports (approval_id TEXT PRIMARY KEY, state TEXT)',
    `CREATE TABLE definition_seeds (seed INTEGER PRIMARY KEY, source_kind TEXT, revision TEXT,
      content_hash TEXT)`,
    ...rows.writtenSkills.flatMap((skill) => [
      `INSERT INTO written_skills VALUES (${[skill.approvalID, skill.proposalID, skill.name, skill.skillHash, skill.state].map((text) => toLiteral(text)).join(', ')}, ${String(skill.approvedAt)}, ${String(skill.updatedAt)})`,
      ...(skill.files === null
        ? []
        : [
            `INSERT OR IGNORE INTO skill_versions VALUES (${toLiteral(skill.skillHash)}, ${toLiteral(skill.name)}, '{}', ${toLiteral(JSON.stringify(skill.files))})`,
          ]),
    ]),
    ...rows.promptApprovals.flatMap((approval) => [
      `INSERT INTO prompt_approvals VALUES (${[approval.approvalID, `proposal-${approval.approvalID}`, approval.promptID, approval.state].map((text) => toLiteral(text)).join(', ')})`,
      ...(approval.exportState === 'none'
        ? []
        : [
            `INSERT INTO prompt_exports VALUES (${toLiteral(approval.approvalID)}, ${toLiteral(approval.exportState)})`,
          ]),
    ]),
    ...rows.seeds.map(
      (seed) =>
        `INSERT INTO definition_seeds (source_kind, revision, content_hash) VALUES (${[seed.sourceKind, seed.revision, seed.contentHash].map((text) => toLiteral(text)).join(', ')})`,
    ),
  ];
}

function toLiteral(text: string): string {
  return `'${text.replaceAll("'", "''")}'`;
}
