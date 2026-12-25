import { checkWrittenSkill } from '@heynixie/skills';
import type { ConversionItem } from '@heynixie/v1-import/extension';
import { collectDefinitionsAccounts } from './collect-definitions-accounts.ts';
import { buildUncoveredItems } from './convert/build-uncovered-items.ts';
import { collectConversionPlan } from './convert/collect-conversion-plan.ts';
import { collectStoodInFor } from './convert/collect-stood-in-for.ts';
import { rewriteCoveredTools } from './convert/rewrite-covered-tools.ts';
import type {
  DefinitionsFolder,
  DefinitionsPlan,
  Excluded,
  ImportedSkill,
  Refusal,
  V1DefinitionsSource,
  V1PromptApproval,
  V1WrittenSkillRow,
} from './types.ts';

// The v1 tables this importer accounts for. v1 built the snapshot tables from the definitions folder
// and the written skills; the import converts the folder itself, so only the written skills carry
// state from these tables.
export const DEFINITIONS_TABLES = [
  'written_skills',
  'skill_versions',
  'snapshot_skills',
  'skill_exports',
  'skill_export_attempts',
  'definition_snapshots',
  'definition_seeds',
  'personas',
  'prompt_approvals',
  'prompt_exports',
  'prompt_export_attempts',
] as const;

// Imports each written skill v1 had in force, and each it retired while no other version of that
// name was in force. An adopted skill lives in the definitions folder, which must hold the files v1
// last seeded, and a superseded one only in history.
export function collectDefinitionsPlan(
  source: V1DefinitionsSource,
  folder: DefinitionsFolder,
): DefinitionsPlan {
  const rows = pickLatestRows(source.writtenSkills);
  const folderRefusal = pickFolderRefusal(source, folder);

  const refusals: Refusal[] = [
    ...(folderRefusal === null ? [] : [folderRefusal]),
    ...collectMissingFilesRefusals(source.writtenSkills),
  ];

  const skills: ImportedSkill[] = [];
  const uncovered: ConversionItem[] = [];

  for (const row of rows) {
    if (row.files === null) {
      continue;
    }

    const imported = toImportedSkill({ ...row, files: row.files }, source);

    if (imported.kind === 'refused') {
      refusals.push(imported.refusal);
    } else {
      skills.push(imported.skill);
      uncovered.push(...imported.uncovered);
    }
  }

  const leftOut = source.writtenSkills.length - rows.length;

  const excluded: Excluded[] = [
    ...(leftOut === 0
      ? []
      : [
          {
            table: 'written_skills',
            rows: leftOut,
            reason:
              'adopted skills, which the definitions folder holds, and superseded or older retired versions, which history keeps',
          },
        ]),
    ...collectApprovalExclusions(source.promptApprovals),
    ...collectTableExclusions(source),
  ];

  const acts = folder.kind === 'read' ? collectConversionPlan(folder.files).acts : [];

  return {
    skills,
    stoodInFor: collectStoodInFor(acts, skills),
    uncovered,
    refusals,
    excluded,
    accounted: collectDefinitionsAccounts(source.tableRowCounts, skills.length),
  };
}

function pickLatestRows(rows: readonly V1WrittenSkillRow[]): readonly V1WrittenSkillRow[] {
  const inForce = new Set(rows.filter((row) => row.state === 'in_force').map((row) => row.name));
  const latest = new Map<string, V1WrittenSkillRow>();

  for (const row of rows) {
    const isCandidate =
      row.state === 'in_force' || (row.state === 'retired' && !inForce.has(row.name));

    const previous = latest.get(row.name);

    if (isCandidate && (previous === undefined || row.updated_at > previous.updated_at)) {
      latest.set(row.name, row);
    }
  }

  return [...latest.values()].toSorted((left, right) => (left.name < right.name ? -1 : 1));
}

// v1 ran the definitions of its last seed. The import keeps them only when the owner's folder holds
// those same files, so the folder must hash to that seed's content, hashed as v1 hashed it. A v1
// that never seeded ran with no definitions, and needs no folder.
function pickFolderRefusal(source: V1DefinitionsSource, folder: DefinitionsFolder): Refusal | null {
  const seed = source.lastSeed;

  if (seed === null) {
    return folder.kind === 'absent'
      ? null
      : {
          code: 'definitions-not-in-v1',
          detail: `v1 never seeded a definitions folder, so it ran with none, but the import was given ${folder.path}. Import again without a definitions folder, and give nixie the folder after the import.`,
        };
  }

  const ran = `v1 last ran the definitions of ${seed.sourceKind} revision ${seed.revision}, whose files hash to ${seed.contentHash}`;

  if (folder.kind === 'absent') {
    return {
      code: 'definitions-folder-missing',
      detail: `${ran}. Give the import the definitions folder at that revision, so it can check that nixie keeps the definitions v1 ran.`,
    };
  }

  if (folder.kind === 'unreadable') {
    return {
      code: 'definitions-folder-unreadable',
      detail: `${ran}, but the definitions folder ${folder.path} can't be read (${folder.reason}). Give a folder the import can read, at that revision.`,
    };
  }

  return folder.contentHashes.includes(seed.contentHash)
    ? null
    : {
        code: 'definitions-folder-differs',
        detail: `${ran}, but the definitions files in ${folder.path} hash to ${folder.contentHashes.join(' or ')}. Put the folder back to that revision and import again, such as with git checkout ${seed.revision} for a git source. To keep the changes, start v1 once on the changed folder so it seeds them, stop it, and import again.`,
      };
}

// A written skill whose hash has no skill_versions row would drop out of the import unseen, so the
// source counts as damaged.
function collectMissingFilesRefusals(rows: readonly V1WrittenSkillRow[]): readonly Refusal[] {
  const names = [...new Set(rows.filter((row) => row.files === null).map((row) => row.name))];

  return names.toSorted().map((name) => ({
    code: 'source-damaged',
    detail: `v1 holds no files for a version of the written skill ${name}. Restore the v1 data from a backup taken by v1, and import again.`,
  }));
}

type ImportedOrRefused =
  | {
      readonly kind: 'imported';
      readonly skill: ImportedSkill;
      readonly uncovered: readonly ConversionItem[];
    }
  | { readonly kind: 'refused'; readonly refusal: Refusal };

function toImportedSkill(
  row: V1WrittenSkillRow & { readonly files: string },
  source: Pick<V1DefinitionsSource, 'recordSequences' | 'retiredByAssistant'>,
): ImportedOrRefused {
  const files = parseFiles(row.files);

  const checked =
    files === null
      ? null
      : checkWrittenSkill(
          row.name,
          Object.entries(files).map(([path, text]) => ({ path, text })),
        );

  if (files === null || checked === null || checked.kind === 'refused') {
    const problems = checked?.kind === 'refused' ? checked.problems : [];

    return refuseUnreadable(row.name, problems);
  }

  if (checked.skill.version !== row.skill_hash) {
    return {
      kind: 'refused',
      refusal: {
        code: 'written-skill-damaged',
        detail: `the files of the written skill ${row.name} no longer hash to its recorded version. Restore the v1 data from a backup taken by v1, and import again.`,
      },
    };
  }

  // The hash above covers v1's own text, so the tools take this release's names only after it.
  const rewritten = rewriteCoveredTools(checked.skill.files.get('SKILL.md') ?? '');

  const converted = checkWrittenSkill(
    row.name,
    [...checked.skill.files].map(([path, text]) => ({
      path,
      text: path === 'SKILL.md' ? rewritten.text : text,
    })),
  );

  // A header that has to be written out again shows a character that v1's text held as an escape.
  if (converted.kind === 'refused') {
    return refuseUnreadable(row.name, converted.problems);
  }

  return {
    kind: 'imported',
    skill: {
      name: row.name,
      version: converted.skill.version,
      files: Object.fromEntries(converted.skill.files),
      writtenAtMs: row.approved_at,
      retiredAtMs: row.state === 'retired' ? row.updated_at : null,
      isUndone: row.state === 'retired' && !source.retiredByAssistant.has(row.approval_id),
      sourceSequences: source.recordSequences.get(row.approval_id) ?? [],
    },
    uncovered: buildUncoveredItems(row.name, rewritten.dropped),
  };
}

function parseFiles(text: string): Readonly<Record<string, string>> | null {
  let parsed: unknown;

  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return null;
  }

  const entries = Object.entries(parsed);

  return entries.every(([, value]) => typeof value === 'string')
    ? Object.fromEntries(entries.map(([path, value]) => [path, String(value)]))
    : null;
}

function refuseUnreadable(name: string, problems: readonly string[]): ImportedOrRefused {
  const found = problems.length === 0 ? '' : ` (${problems.join('; ')})`;

  return {
    kind: 'refused',
    refusal: {
      code: 'written-skill-unreadable',
      detail: `the written skill ${name} fails v2's skill checks${found}. Retire it in v1, or fix its files there, then stop v1 and import again.`,
    },
  };
}

// v1 ran an approved prompt or persona override only once its export merged into the definitions
// and v1 seeded them again, so the folder check covers each one that ran. Each other one is
// reported by what became of its export, with the prompts it would have changed.
function collectApprovalExclusions(approvals: readonly V1PromptApproval[]): readonly Excluded[] {
  const current = approvals.filter((approval) => approval.state === 'current');

  const groups = [
    {
      approvals: approvals.filter((approval) => approval.state !== 'current'),
      reason: 'approvals that a later approval of the same prompt replaced',
    },
    {
      approvals: current.filter((approval) => approval.exportState === 'none'),
      reason: 'approved overrides v1 never exported, so never ran',
    },
    {
      approvals: current.filter((approval) => approval.exportState === 'closed'),
      reason: 'approved overrides whose export closed without a merge, so never ran',
    },
    {
      approvals: current.filter((approval) => approval.exportState === 'opened'),
      reason:
        'approved overrides whose export is open; one ran only if it merged and v1 seeded it, and the definitions folder check covers that',
    },
  ];

  return groups
    .filter((group) => group.approvals.length > 0)
    .map((group) => ({
      table: 'prompt_approvals',
      rows: group.approvals.length,
      reason: `${group.reason}: ${[...new Set(group.approvals.map((approval) => approval.promptID))].join(', ')}`,
    }));
}

const EXCLUDED_REASONS: ReadonlyMap<string, string> = new Map([
  [
    'skill_versions',
    'the files of every skill v1 saw; a written skill in force or retired is imported with its own files',
  ],
  [
    'snapshot_skills',
    'the skills of each v1 snapshot, built from the definitions folder and the written skills',
  ],
  ['skill_exports', 'the Git export of written skills, which v2 does not run'],
  ['skill_export_attempts', 'the Git exports in flight, which v2 does not run'],
  [
    'definition_snapshots',
    'v1 snapshots of the definitions folder, which the import converts from the folder itself',
  ],
  [
    'definition_seeds',
    'v1 reads of the definitions folder, which the import checks the folder against',
  ],
  [
    'personas',
    'the persona of each v1 snapshot, which the import converts from the definitions folder',
  ],
  ['prompt_exports', 'the Git export of prompt overrides, which v2 does not run'],
  ['prompt_export_attempts', 'the Git exports in flight, which v2 does not run'],
]);

function collectTableExclusions(source: V1DefinitionsSource): readonly Excluded[] {
  return [...EXCLUDED_REASONS].flatMap(([table, reason]) => {
    const rows = source.tableRowCounts.get(table) ?? 0;

    return rows === 0 ? [] : [{ table, rows, reason }];
  });
}
