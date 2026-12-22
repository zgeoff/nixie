import type {
  ConversionReport,
  FeatureImporter,
  Refusal,
  TableAccount,
  V1Source,
} from '@heynixie/v1-import/extension';
import invariant from 'tiny-invariant';
import { applyV1RuleConversion } from './apply-v1-rule-conversion.ts';
import { convertV1Rules } from './convert-v1-rules.ts';
import { readV1RuleSource } from './read-v1-rule-source.ts';
import type { ConversionContext, V1RuleConversion } from './types.ts';
import { collectV1PartialEffects } from './v1-tools/collect-v1-partial-effects.ts';
import { collectV1ToolEffects } from './v1-tools/collect-v1-tool-effects.ts';
import { V1_CONDITIONAL_EFFECTS } from './v1-tools/v1-conditional-effects.ts';

export interface V1RulesOptions {
  // the coarse effects each v1 tool declared in code, such as send, by the tool's v1 name; the
  // snapshot in force adds the definitions folder's overrides
  readonly v1ToolEffects: ReadonlyMap<string, readonly string[]>;

  // every operation the distribution installs, with the effects it declares
  readonly effects: ReadonlyMap<string, readonly string[]>;

  // every operation the distribution installs, with the argument paths its input takes
  readonly arguments: ReadonlyMap<string, ReadonlySet<string>>;

  // the v2 task the import made for each v1 task, by the task's definition ID, once the tasks are
  // staged
  readonly readTaskIDs: () => ReadonlyMap<string, string>;

  // the actor of the host's commands, once the conversion window has bound the actors
  readonly readHostID: () => string;
}

const V1_RULE_TABLES = [
  'rules',
  'runtime_rules',
  'rule_versions',
  'definition_rules',
  'rule_revisions',
  'snapshot_rules',
  'seeded_rules',
  'rule_fires',
  'closed_rule_proposals',
  'suggested_rule_answers',
  'suggested_rule_checks',
  'suggested_rule_groups',
];

const STAND_IN_ID = '00000000-0000-4000-8000-000000000000';

// Converts v1's rules in force through rules.change in the conversion window. Run writes nothing:
// it only takes the assistant's ID, which every converted rule names.
export function v1Rules(options: V1RulesOptions): FeatureImporter {
  let assistantID: string | null = null;

  return {
    name: 'rules',
    tables: V1_RULE_TABLES,
    check: (source) => Promise.resolve(readRefusals(source, options)),
    run: (source, target) => {
      assistantID = target.actors.assistantID;

      const conversion = readConversion(source, options, {
        assistantID,
        hostID: STAND_IN_ID,
        taskIDs: new Map(),
      });

      return Promise.resolve({
        counts: {},
        excluded: conversion.excluded,
        accounted: collectRunAccounts(conversion),
      });
    },
    convert: (source, session) => {
      invariant(assistantID !== null, 'convert ran before run');

      const conversion = readConversion(source, options, {
        assistantID,
        hostID: options.readHostID(),
        taskIDs: options.readTaskIDs(),
      });

      return applyV1RuleConversion(conversion, session).then((report): ConversionReport => ({
        ...report,
        accounted: { rules: collectRuleAccount(report) },
      }));
    },
    verify: () => Promise.resolve([]),
  };
}

// Check reads the rules with stand-in IDs, since the actors and tasks get theirs only when staged.
function readRefusals(source: V1Source, options: V1RulesOptions): readonly Refusal[] {
  try {
    return readConversion(source, options, {
      assistantID: STAND_IN_ID,
      hostID: STAND_IN_ID,
      taskIDs: new Map(),
    }).refusals;
  } catch (error) {
    if (
      !(error instanceof TypeError) &&
      !(error instanceof Error && error.name === 'SQLiteError')
    ) {
      throw error;
    }

    return [
      {
        code: 'source-damaged',
        detail: `the v1 rule tables can't be read: ${error.message}. Restore the v1 data from a backup taken by v1, and import again.`,
      },
    ];
  }
}

function readConversion(
  source: V1Source,
  options: V1RulesOptions,
  ids: Pick<ConversionContext, 'assistantID' | 'hostID' | 'taskIDs'>,
): V1RuleConversion {
  const rules = readV1RuleSource(source);

  return convertV1Rules(rules, {
    ...ids,
    effects: options.effects,
    v1ToolEffects: collectV1ToolEffects(options.v1ToolEffects, rules.toolEffects),
    arguments: options.arguments,
    v1PartialEffects: collectV1PartialEffects(
      V1_CONDITIONAL_EFFECTS,
      options.v1ToolEffects,
      rules.toolEffects,
    ),
    nowMs: source.head.recordedAtMs,
  });
}

// Every row the run settles: each row of the tables the conversion only reads, and each rule row
// that is removed or expired. The conversion accounts for every rule in force.
function collectRunAccounts(conversion: V1RuleConversion): Record<string, TableAccount> {
  return Object.fromEntries(
    V1_RULE_TABLES.map((table) => [
      table,
      {
        kind: 'rows',
        imported: 0,
        skipped: conversion.excluded
          .filter((entry) => entry.table === table)
          .reduce((sum, entry) => sum + entry.rows, 0),
        pending: 0,
        unrepresentable: 0,
      },
    ]),
  );
}

function collectRuleAccount(report: ConversionReport): TableAccount {
  return {
    kind: 'rows',
    imported: report.applied.length,
    skipped: 0,
    pending: report.pending.length,
    unrepresentable: report.unrepresentable.length,
  };
}
