import { importEvents } from '@heynixie/events/import';
import type { Sql } from '@heynixie/storage';
import type { FeatureImporter, StagedStore, V1Source } from '@heynixie/v1-import/extension';
import { buildSkillEvents } from './build-skill-events.ts';
import { DEFINITIONS_TABLES, collectDefinitionsPlan } from './collect-definitions-plan.ts';
import { collectSkillMismatches } from './collect-skill-mismatches.ts';
import type { StagedSkillRow } from './collect-skill-mismatches.ts';
import { readDefinitionsFolder } from './read-definitions-folder.ts';
import { readV1DefinitionsSource } from './read-v1-definitions-source.ts';
import type { DefinitionsPlan } from './types.ts';

export interface V1DefinitionsOptions {
  // The owner's definitions folder at the revision v1 last seeded, or null for a v1 that never
  // seeded any.
  readonly definitionsDir: string | null;
}

// Imports the skills the assistant wrote in v1, and accounts for every other v1 definitions table.
// The owner's definitions folder stays the input for everything else, so the import refuses unless
// it holds the files v1 last seeded.
export function v1Definitions(options: V1DefinitionsOptions): FeatureImporter {
  return {
    name: 'definitions',
    tables: DEFINITIONS_TABLES,
    check: async (source) => {
      const plan = await readPlan(source, options);

      return plan.refusals;
    },
    run: async (source, target) => {
      const plan = await readPlan(source, options);

      return runDefinitionsImport(plan, target);
    },
    verify: async (source, target) => {
      const plan = await readPlan(source, options);

      return readMismatches(plan, target);
    },
  };
}

// A source missing a column the importer reads, or holding a value of the wrong type, is damaged.
// Check reports it as a refusal, so the import stops before any write.
async function readPlan(source: V1Source, options: V1DefinitionsOptions): Promise<DefinitionsPlan> {
  const folder = await readDefinitionsFolder(options.definitionsDir);

  try {
    return collectDefinitionsPlan(readV1DefinitionsSource(source), folder);
  } catch (error) {
    if (
      !(error instanceof TypeError) &&
      !(error instanceof Error && error.name === 'SQLiteError')
    ) {
      throw error;
    }

    return {
      skills: [],
      refusals: [
        {
          code: 'source-damaged',
          detail: `the v1 definitions tables can't be read: ${error.message}. Restore the v1 data from a backup taken by v1, and import again.`,
        },
      ],
      excluded: [],
    };
  }
}

function runDefinitionsImport(plan: DefinitionsPlan, target: StagedStore) {
  if (plan.refusals.length > 0) {
    throw new Error(
      `run called on a source that check refused: ${plan.refusals.map((refusal) => refusal.code).join(', ')}`,
    );
  }

  const records = plan.skills.flatMap((skill) =>
    buildSkillEvents(skill, {
      assistantID: target.actors.assistantID,
      eventIDOf: (sequence) => target.eventIDOf(sequence),
      newID: () => crypto.randomUUID(),
    }),
  );

  const result = target.transaction((sql, log) => {
    if (records.length > 0 && !hasSkillsTable(sql)) {
      throw new Error(
        'v1 holds skills the assistant wrote, but this nixie runs no skills feature to import them into',
      );
    }

    return importEvents(sql, log, records);
  });

  if (result.kind === 'refused') {
    throw new Error(
      `the event log refused an imported skill event (${result.reason}): ${result.detail}`,
    );
  }

  return {
    counts: {
      writtenSkills: plan.skills.filter((skill) => skill.retiredAtMs === null).length,
      retiredSkills: plan.skills.filter((skill) => skill.retiredAtMs !== null).length,
    },
    excluded: plan.excluded,
  };
}

// A nixie built without the skills feature has no skills table.
function hasSkillsTable(sql: Sql): boolean {
  return (
    sql.get(
      "SELECT 1 AS found FROM sqlite_master WHERE type = 'table' AND name = 'skills_written'",
    ) !== undefined
  );
}

function readMismatches(plan: DefinitionsPlan, target: StagedStore) {
  const staged = target.transaction((sql) =>
    hasSkillsTable(sql)
      ? sql.all('SELECT name, version, state FROM skills_written').map((row) => toStagedRow(row))
      : [],
  );

  return collectSkillMismatches(plan.skills, staged);
}

function toStagedRow(row: Readonly<Record<string, unknown>>): StagedSkillRow {
  const name = row['name'];
  const version = row['version'];
  const state = row['state'];

  if (typeof name !== 'string' || typeof version !== 'string' || typeof state !== 'string') {
    throw new TypeError(
      `skills_written holds a row of an unexpected shape: ${JSON.stringify(name)}`,
    );
  }

  return { name, version, state };
}
