import type { SkillFile } from '@heynixie/skills';
import type { ConversionItem, TableAccount } from '@heynixie/v1-import/extension';

// The v1 rows the definitions importer reads, as v1 at 47e72bf47 stores them.

// A written_skills row joined to its skill_versions row. files is v1's JSON object of path to text,
// or null when v1 holds no skill_versions row for the skill's hash.
export interface V1WrittenSkillRow {
  readonly approval_id: string;
  readonly proposal_id: string;
  readonly name: string;
  readonly skill_hash: string;
  readonly state: string;
  readonly approved_at: number;
  readonly updated_at: number;
  readonly files: string | null;
}

export interface V1DefinitionsSource {
  readonly writtenSkills: readonly V1WrittenSkillRow[];

  // the v1 records of each written skill's approval or proposal, by approval ID, oldest first
  readonly recordSequences: ReadonlyMap<string, readonly number[]>;

  // the approval IDs of the written skills that the assistant retired; the owner's undo retired any other
  readonly retiredByAssistant: ReadonlySet<string>;

  readonly promptApprovals: readonly V1PromptApproval[];

  // the seed v1 ran last, which decided the definitions in force; null when v1 never seeded any
  readonly lastSeed: V1Seed | null;
  readonly tableRowCounts: ReadonlyMap<string, number>;
}

// An owner-approved prompt or persona override. v1 ran one only after its export merged into the
// definitions and v1 seeded them again.
export interface V1PromptApproval {
  readonly promptID: string;
  readonly state: string;

  // the export's state, or none when v1 never exported it
  readonly exportState: 'none' | 'opened' | 'closed';
}

export interface V1Seed {
  readonly sourceKind: string;
  readonly revision: string;
  readonly contentHash: string;
}

// The definitions folder the owner gives the import, read with v1's rules: the hash of its
// definitions files, with and without the voice folder, which v1 read only with voice on.
export type DefinitionsFolder =
  | { readonly kind: 'absent' }
  | {
      readonly kind: 'read';
      readonly path: string;
      readonly contentHashes: readonly string[];

      // each definitions file v1 read, by its path inside the folder
      readonly files: ReadonlyMap<string, Uint8Array>;
    }
  | { readonly kind: 'unreadable'; readonly path: string; readonly reason: string };

export interface ImportedSkill {
  readonly name: string;
  readonly version: string;
  readonly files: Readonly<Record<string, string>>;
  readonly writtenAtMs: number;

  // the time v1 retired it, or null for a skill in force
  readonly retiredAtMs: number | null;

  // whether the owner's undo retired it, so the assistant can't restore it
  readonly isUndone: boolean;
  readonly sourceSequences: readonly number[];
}

export interface Refusal {
  readonly code: string;
  readonly detail: string;
}

export interface Excluded {
  readonly table: string;
  readonly rows: number;
  readonly reason: string;
}

export interface DefinitionsPlan {
  readonly skills: readonly ImportedSkill[];

  // the owner's skills that a written skill of the same name stands in for
  readonly stoodInFor: readonly ImportedSkill[];

  // the tools that a written skill covered in v1 and this release doesn't have
  readonly uncovered: readonly ConversionItem[];
  readonly refusals: readonly Refusal[];
  readonly excluded: readonly Excluded[];

  // by claimed table, what became of its rows
  readonly accounted: Readonly<Record<string, TableAccount>>;
}

// One v2 operation the conversion acts as the owner, for one v1 definition named by what.
export type ConversionAct =
  | {
      readonly what: string;
      readonly operation: 'skills.write';
      readonly input: { readonly name: string; readonly files: readonly SkillFile[] };
    }
  | {
      readonly what: string;
      readonly operation: 'skills.switch' | 'instructions.change';
      readonly input: Readonly<Record<string, unknown>>;
    };

export interface ConversionPlan {
  readonly acts: readonly ConversionAct[];

  // v1 definitions this release cannot hold, each by its v1 name and never its content
  readonly unrepresentable: readonly ConversionItem[];
}
