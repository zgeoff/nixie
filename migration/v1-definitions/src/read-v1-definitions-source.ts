import type { V1Source } from '@heynixie/v1-import/extension';
import { DEFINITIONS_TABLES } from './collect-definitions-plan.ts';
import type { V1DefinitionsSource, V1PromptApproval, V1Seed, V1WrittenSkillRow } from './types.ts';

// Reads the written skills with their files, the v1 records about each, and the row count of every
// table the importer accounts for. A missing table reads as empty, as v1 creates them on demand.
export function readV1DefinitionsSource(source: V1Source): V1DefinitionsSource {
  const present = new Set(
    source
      .all("SELECT name FROM sqlite_master WHERE type = 'table'")
      .map((row) => pickText(row, 'name')),
  );

  const tableRowCounts = new Map(
    DEFINITIONS_TABLES.filter((table) => present.has(table)).map((table) => [
      table,
      pickNumber(source.get(`SELECT count(*) AS rows FROM ${table}`), 'rows'),
    ]),
  );

  const writtenSkills = present.has('written_skills')
    ? source
        .all(
          `SELECT written.approval_id, written.proposal_id, written.name, written.skill_hash,
            written.state, written.approved_at, written.updated_at, version.files
            FROM written_skills AS written
            LEFT JOIN skill_versions AS version ON version.skill_hash = written.skill_hash
            ORDER BY written.name, written.updated_at`,
        )
        .map((row) => toWrittenSkillRow(row))
    : [];

  // v1 creates prompt_exports with prompt_approvals, so a source missing it is damaged.
  const promptApprovals = present.has('prompt_approvals')
    ? source
        .all(
          `SELECT approval.prompt_id, approval.state, export.state AS export_state
            FROM prompt_approvals AS approval
            LEFT JOIN prompt_exports AS export ON export.approval_id = approval.approval_id
            ORDER BY approval.prompt_id`,
        )
        .map((row) => toPromptApproval(row))
    : [];

  const lastSeedRow = present.has('definition_seeds')
    ? source.get(
        'SELECT source_kind, revision, content_hash FROM definition_seeds ORDER BY seed DESC LIMIT 1',
      )
    : undefined;

  const lastSeed = lastSeedRow === undefined || lastSeedRow === null ? null : toSeed(lastSeedRow);

  return {
    writtenSkills,
    retiredByAssistant: writtenSkills.length === 0 ? new Set() : readRetiredByAssistant(source),
    recordSequences: readRecordSequences(source, writtenSkills),
    promptApprovals,
    lastSeed,
    tableRowCounts,
  };
}

function pickText(row: unknown, column: string): string {
  const value = pickColumn(row, column);

  if (typeof value !== 'string') {
    throw new TypeError(`v1 column ${column} holds no text`);
  }

  return value;
}

function pickColumn(row: unknown, column: string): unknown {
  if (typeof row !== 'object' || row === null || !(column in row)) {
    throw new TypeError(`a v1 row has no column ${column}`);
  }

  return Object.getOwnPropertyDescriptor(row, column)?.value;
}

function pickNumber(row: unknown, column: string): number {
  const value = pickColumn(row, column);

  if (typeof value !== 'number') {
    throw new TypeError(`v1 column ${column} holds no number`);
  }

  return value;
}

function toWrittenSkillRow(row: unknown): V1WrittenSkillRow {
  return {
    approval_id: pickText(row, 'approval_id'),
    proposal_id: pickText(row, 'proposal_id'),
    name: pickText(row, 'name'),
    skill_hash: pickText(row, 'skill_hash'),
    state: pickText(row, 'state'),
    approved_at: pickNumber(row, 'approved_at'),
    updated_at: pickNumber(row, 'updated_at'),
    files: pickNullableText(row, 'files'),
  };
}

function pickNullableText(row: unknown, column: string): string | null {
  const value = pickColumn(row, column);

  return value === null ? null : pickText(row, column);
}

function toPromptApproval(row: unknown): V1PromptApproval {
  const exportState = pickColumn(row, 'export_state');

  return {
    promptID: pickText(row, 'prompt_id'),
    state: pickText(row, 'state'),
    exportState: exportState === 'opened' || exportState === 'closed' ? exportState : 'none',
  };
}

function toSeed(row: unknown): V1Seed {
  return {
    sourceKind: pickText(row, 'source_kind'),
    revision: pickText(row, 'revision'),
    contentHash: pickText(row, 'content_hash'),
  };
}

// v1 wrote this record for the assistant's own retirement alone, and another for the owner's undo.
function readRetiredByAssistant(source: V1Source): ReadonlySet<string> {
  return new Set(
    source
      .all(
        `SELECT json_extract(payload, '$.approvalID') AS approval_id FROM records
          WHERE kind = 'skills.retired' AND json_valid(payload)
            AND json_extract(payload, '$.approvalID') IS NOT NULL`,
      )
      .map((record) => pickText(record, 'approval_id')),
  );
}

// The skills records that name a written skill's approval or the proposal it answered.
function readRecordSequences(
  source: V1Source,
  rows: readonly V1WrittenSkillRow[],
): ReadonlyMap<string, readonly number[]> {
  return new Map(
    rows.map((row) => [
      row.approval_id,
      source
        .all(
          `SELECT sequence FROM records
            WHERE kind >= 'skills.' AND kind < 'skills/' AND json_valid(payload)
              AND (json_extract(payload, '$.approvalID') = ? OR json_extract(payload, '$.proposalID') = ?)
            ORDER BY sequence`,
          row.approval_id,
          row.proposal_id,
        )
        .map((record) => pickNumber(record, 'sequence')),
    ]),
  );
}
