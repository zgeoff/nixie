import type { InvalidInput, ReadTx, WriteTx } from '@heynixie/kernel';
import { defineFeature, done, invalid, refuse } from '@heynixie/kernel';
import { versioned } from '@heynixie/versions';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { isWidening } from './change/is-widening.ts';
import type { RuleChange } from './change/is-widening.ts';
import { checkCondition } from './condition/check-condition.ts';
import { LAPSE_EVERY_MS, RULE_LAPSED_KIND } from './constants.ts';
import { collectDraftRules } from './draft/collect-draft-rules.ts';
import { buildListStanding } from './mandate/build-list-standing.ts';
import { buildProposeMandate } from './mandate/build-propose-mandate.ts';
import { DEFAULT_MAX_MANDATE_HOURS } from './mandate/constants.ts';
import { collectRuleIssues } from './match/collect-rule-issues.ts';
import { pickRuling } from './match/pick-ruling.ts';
import type { RulesRuling } from './match/pick-ruling.ts';
import { collectRulesSince } from './policy/collect-rules-since.ts';
import { pickConsent } from './policy/pick-consent.ts';
import { readPlaces } from './policy/read-places.ts';
import { readUses } from './policy/read-uses.ts';
import { toConditionInput, toRuledAction } from './policy/to-ruled-action.ts';
import type { ListKeeper, RulesPolicyConfig } from './policy/types.ts';
import { collectJobRuleChanges } from './propose/collect-job-rule-changes.ts';
import { buildLapsesMigration } from './schema/build-lapses-migration.ts';
import { buildLapsesProjection } from './schema/build-lapses-projection.ts';
import { buildMandateRulesMigration } from './schema/build-mandate-rules-migration.ts';
import { buildMandateRulesProjection } from './schema/build-mandate-rules-projection.ts';
import {
  changeInputSchema,
  changeOutputSchema,
  changeRefusalSchema,
  historyOutputSchema,
  listInputSchema,
  listOutputSchema,
  missingSchema,
  proposeJobInputSchema,
  proposeJobOutputSchema,
  ruleIDSchema,
  testInputSchema,
  testOutputSchema,
} from './schema/constants.ts';
import type { ChangeInput } from './schema/constants.ts';
import { ruleBodySchema } from './schema/rule-body-schema.ts';
import type { RulesScope, RulesTables } from './schema/rules-tables.ts';
import { readRuleRef } from './tables/read-rule-ref.ts';
import type { RuleBody, RuledAction, StoredRule } from './types.ts';

type ListedRule = StoredRule & { readonly state: 'active' | 'retired' };

const READ_IMPACT = {
  changesData: false,
  undoable: true,
  destinations: [],
  widensAccess: false,
} as const;

// The rules feature: each rule a versioned item with no undo, its operations, and the policy the
// distribution hands the kernel. One per host.
const OWN_ACTION_ISSUE =
  "the rules never decide your own actions, so these rulings don't apply to this one; only a change that widens access may need your tap";

export interface RulesOptions {
  // the longest a mandate may last
  readonly maxMandateHours?: number;
}

export function createRules(options: RulesOptions = {}) {
  const maxMandateHours = options.maxMandateHours ?? DEFAULT_MAX_MANDATE_HOURS;

  const items = versioned<RulesTables>()({
    owner: 'rules',
    type: 'rule',
    body: ruleBodySchema,
    undo: false,
  });

  const kit = defineFeature<RulesTables>()({
    name: 'rules',
    subjects: { rule: { shortIDPrefix: 'rul' } },
    migrations: [...items.migrations, buildLapsesMigration(), buildMandateRulesMigration()],
  });

  // The policy's config, which says which operations there are, the zone and your actor.
  let config: RulesPolicyConfig | null = null;
  const readPlaceLists = (): Readonly<Record<string, ListKeeper>> => config?.placeLists ?? {};

  const readKnown = (): ReadonlySet<string> | null => {
    if (config === null) {
      return null;
    }

    // an operation that declares effects is known by them alone; a bare one is its own effect
    return new Set(
      config
        .operations()
        .flatMap((listed): readonly string[] =>
          listed.effects.length === 0 ? [listed.operation] : listed.effects,
        ),
    );
  };

  const readListed = (operation: string) =>
    config?.operations().find((listed) => listed.operation === operation);

  const readEffects = (operation: string): readonly string[] => {
    const effects = readListed(operation)?.effects ?? [];

    return effects.length === 0 ? [operation] : effects;
  };

  const readStoredRules = async (
    tx: ReadTx<RulesScope>,
    state: 'active' | 'retired' | 'any',
  ): Promise<readonly ListedRule[]> => {
    const known = readKnown();

    const kept = new Set(Object.keys(readPlaceLists()));

    const stored: ListedRule[] = [];

    const heads = await items.list(tx, { state });

    const reads = await items.readMany(
      tx,
      heads.map((head) => head.item),
    );

    for (const [index, head] of heads.entries()) {
      const read = reads[index];

      invariant(read !== undefined, 'a batch holds a read for each rule it was given');

      const base = {
        item: head.item,
        shortID: head.shortID,
        version: head.version,
        state: head.state,
      };

      if (read.kind === 'found') {
        const issues = collectRuleIssues(read.item.body, known, kept);

        stored.push({
          ...base,
          atMs: read.item.atMs,
          changedAtMs: head.changedAtMs,
          body: read.item.body,
          issues,
        });
      } else if (read.kind === 'damaged') {
        const issue = `it can't be read (${read.detail}), so every action asks`;

        stored.push({
          ...base,
          atMs: head.changedAtMs,
          changedAtMs: head.changedAtMs,
          body: null,
          issues: [issue],
        });
      }
    }

    return stored;
  };

  const readChange = async (
    tx: ReadTx<RulesScope>,
    input: ChangeInput,
  ): Promise<RuleChange | null> => {
    if (input.kind === 'write') {
      return { kind: 'write', after: input.body };
    }

    const item = await readRuleRef(tx, input.rule);

    const read = item === null ? null : await items.read(tx, item);

    if (read?.kind !== 'found') {
      return null;
    }

    const before = read.item.body;

    return match(input)
      .with({ kind: 'edit' }, (edit): RuleChange => ({ kind: 'edit', before, after: edit.body }))
      .with({ kind: 'retire' }, (): RuleChange => ({ kind: 'retire', before }))
      .with({ kind: 'restore' }, (): RuleChange => ({ kind: 'restore', before }))
      .exhaustive();
  };

  const writeChange = async (tx: WriteTx<RulesScope>, input: ChangeInput) => {
    if (input.kind === 'write') {
      return items.write(tx, input.body);
    }

    const item = await readRuleRef(tx, input.rule);

    if (item === null) {
      return { kind: 'missing' } as const;
    }

    return match(input)
      .with({ kind: 'edit' }, (edit) => items.edit(tx, item, { base: edit.base, body: edit.body }))
      .with({ kind: 'retire' }, (retire) => items.retire(tx, item, retire.base))
      .with({ kind: 'restore' }, (restore) => items.restore(tx, item, restore.base))
      .exhaustive();
  };

  const readZone = () => config?.readZone() ?? 'UTC';

  const writeRule = async (tx: WriteTx<RulesScope>, body: RuleBody) => {
    const written = await items.write(tx, body);

    if (written.kind === 'refused') {
      return { kind: 'refused' as const, message: written.message };
    }

    invariant(written.kind === 'applied', `a new rule was ${written.kind}, not written`);

    return { kind: 'written' as const, rule: written.item };
  };

  const operations = {
    'rules.propose-mandate': kit.operation(
      buildProposeMandate({ maxHours: maxMandateHours, readZone, writeRule }),
    ),

    'rules.list-standing': kit.operation(
      buildListStanding({
        maxHours: maxMandateHours,
        readZone,
        readActiveRules: (tx) => readStoredRules(tx, 'active'),
      }),
    ),

    'rules.list': kit.operation({
      description:
        "Lists the rules that decide which actions run, ask or are refused, with each rule's version and anything that keeps it from being checked.",
      input: listInputSchema,
      output: listOutputSchema,
      impact: () => READ_IMPACT,
      describe: () => ({ sentence: 'List the rules', fields: [] }),
      apply: async (tx, input) => {
        const stored = await readStoredRules(tx, input.state ?? 'active');

        return done(
          stored.map((rule) => ({
            rule: rule.shortID,
            item: rule.item.id,
            version: rule.version,
            state: rule.state,
            atMs: rule.atMs,
            body: rule.body,
            issues: [...rule.issues],
          })),
        );
      },
    }),

    'rules.history': kit.operation({
      description: 'Lists every version of one rule, oldest first.',
      input: z.object({ rule: ruleIDSchema }),
      output: historyOutputSchema,
      refusal: missingSchema,
      impact: () => READ_IMPACT,
      describe: (input) => ({ sentence: `Show the history of the rule ${input.rule}`, fields: [] }),
      apply: async (tx, input) => {
        const item = await readRuleRef(tx, input.rule);

        if (item === null) {
          return refuse({ code: 'missing' });
        }

        const versions = [];

        for (const head of await items.history(tx, item)) {
          const read = await items.read(tx, item, head.version);

          const body = read.kind === 'found' ? read.item.body : null;

          versions.push({ version: head.version, atMs: head.atMs, actorID: head.actorID, body });
        }

        return done(versions);
      },
    }),

    'rules.change': kit.operation({
      description:
        "Writes a rule, or edits, retires or restores one against the version you read. A change that could let more actions through widens access. A rule change can't be undone; change the rule again instead.",
      input: changeInputSchema,
      output: changeOutputSchema,
      refusal: changeRefusalSchema,
      check: (input) => collectConditionIssues(input),
      impact: async (input, tx) => {
        const change = await readChange(tx, input);

        return {
          changesData: true,
          undoable: false,
          destinations: [],
          widensAccess: change === null || isWidening(change),
        };
      },
      describe: async (input, tx) => {
        const change = await readChange(tx, input);

        return describeChange(input, change);
      },
      apply: async (tx, input) => {
        const result = await writeChange(tx, input);

        return match(result)
          .with({ kind: 'applied' }, (applied) =>
            done({ rule: applied.item.shortID, version: applied.item.version }),
          )
          .with({ kind: 'stale' }, (stale) => refuse({ code: 'stale', current: stale.current }))
          .with({ kind: 'unchanged' }, () => refuse({ code: 'unchanged' }))
          .with({ kind: 'missing' }, { kind: 'refused' }, () => refuse({ code: 'missing' }))
          .with({ kind: 'damaged' }, (damaged) =>
            refuse({ code: 'damaged', detail: damaged.detail }),
          )
          .exhaustive();
      },
    }),

    'rules.propose-job': kit.operation({
      description:
        'Builds the rule changes a yes to a job proposes: an exception for the job on each ask rule its runs always meet, and an allow for the job for each operation no rule covers. Changes no rule.',
      input: proposeJobInputSchema,
      output: proposeJobOutputSchema,
      impact: () => READ_IMPACT,
      describe: (input) => ({
        sentence: `Propose the rules for the job ${input.job.id}`,
        fields: [],
      }),
      apply: async (tx, input) => {
        const stored = await readStoredRules(tx, 'active');

        const jobOperations = input.operations.map((operation) => ({
          operation,
          effects: readEffects(operation),
        }));

        const proposed = collectJobRuleChanges({
          rules: stored,
          job: input.job,
          runType: input.runType,
          actorID: input.actorID,
          operations: jobOperations,
          atMs: tx.nowMs,
        });

        const changes = proposed.changes.map((change): ChangeInput =>
          change.rule === null
            ? { kind: 'write', body: change.body }
            : {
                kind: 'edit',
                rule: change.rule.shortID,
                base: change.rule.version,
                body: change.body,
              },
        );

        return done({
          changes,
          mayStillAsk: [...proposed.mayStillAsk],
          refused: [...proposed.refused],
        });
      },
    }),

    'rules.test': kit.operation({
      description:
        'Shows how the rules in force, and the rules with a draft in place, would decide one action, without running it or changing a rule. Reads the rules alone, before the consent the distribution adds.',
      input: testInputSchema,
      output: testOutputSchema,
      refusal: missingSchema,
      impact: () => READ_IMPACT,
      describe: (input) => ({
        sentence: `Test a draft of the rule ${input.draft.body.name} on ${input.action.operation}`,
        fields: [],
      }),
      apply: async (tx, input) => {
        const stored = await readStoredRules(tx, 'active');

        const known = readKnown();

        const listNames = new Set(Object.keys(readPlaceLists()));

        const issues = collectRuleIssues(input.draft.body, known, listNames);
        const draft = { rule: input.draft.rule ?? null, body: input.draft.body };
        const drafted = collectDraftRules(stored, draft, issues, tx.nowMs);

        if (drafted === null) {
          return refuse({ code: 'missing' as const });
        }

        const marked = readListed(input.action.operation)?.content;
        const tested = input.action.impact;

        const action: RuledAction = {
          operation: input.action.operation,
          actorID: input.action.actorID,
          effects: readEffects(input.action.operation),
          cause: input.action.cause ?? [],
          impact: {
            changesData: tested.changesData,
            undoable: tested.undoable,
            widensAccess: tested.widensAccess,
            destinations: await readPlaces(tx.wired, tested.destinations, readPlaceLists()),
            ...(tested.uses === undefined ? {} : { uses: tested.uses }),
            ...(tested.price === undefined ? {} : { price: tested.price }),
          },
          input: input.action.input,
          contentArgs: marked === undefined || marked === null ? 'all' : new Set(marked),
          atMs: tx.nowMs,
          zone: readZone(),
        };

        const condition = toConditionInput(action);

        const decide = (inForce: readonly StoredRule[]): RulesRuling =>
          known === null
            ? {
                kind: 'ask',
                text: 'the rules have not read the installed effects yet',
                credits: [],
              }
            : pickRuling(inForce, action, () => ({ condition }));

        const toTested = (ruled: RulesRuling) => ({
          kind: ruled.kind,
          text: ruled.text,
          credits: ruled.credits.map((rule) => ({
            rule: rule.shortID,
            version: rule.version,
            isDraft: rule === drafted.draft,
          })),
        });

        return done({
          current: toTested(decide(stored)),
          draft: toTested(decide(drafted.rules)),
          issues:
            input.action.actorID === config?.you ? [...issues, OWN_ACTION_ISSUE] : [...issues],
        });
      },
    }),
  } as const;

  const lapses = kit.worker({
    name: 'rule-lapses',
    runsWhileHeld: true,
    everyMs: LAPSE_EVERY_MS,
    work: async (context) => {
      await context.write(async (tx) => {
        const lapsed = await tx.db.selectFrom('rules_lapses').selectAll().execute();

        const recorded = new Set(lapsed.map((row) => `${row.item_id}:${String(row.version)}`));

        const stored = await readStoredRules(tx, 'active');

        const due = stored.filter(
          (rule) =>
            rule.body !== null &&
            rule.body.ruling !== 'allow' &&
            rule.body.expiresAtMs !== undefined &&
            rule.body.expiresAtMs <= context.atMs &&
            !recorded.has(`${rule.item.id}:${String(rule.version)}`),
        );

        for (const rule of due) {
          await tx.append({
            kind: RULE_LAPSED_KIND,
            subject: { type: 'rules.rule', id: rule.item.id },
            clear: { version: rule.version },
          });
        }
      });
    },
  });

  const feature = kit.feature({
    operations,
    projections: [items.projection, buildLapsesProjection(), buildMandateRulesProjection()],
    workers: [lapses],
  });

  const policy = (chosen: RulesPolicyConfig) => {
    config = chosen;

    return kit.policy(async (input, tx) => {
      const stored = input.actor.id === chosen.you ? [] : await readStoredRules(tx, 'active');
      const known = readKnown();

      const places = await readPlaces(tx.wired, input.impact.destinations, readPlaceLists());
      const uses = await readUses(tx.wired, input.impact.uses ?? [], chosen.readShortID);

      const action = toRuledAction(input, chosen.readZone(), { places, uses });
      const condition = toConditionInput(action);

      const ruleRuling = (latestAfterMs: number | null) => {
        if (known === null) {
          return null;
        }

        const since = collectRulesSince(stored, latestAfterMs);

        return pickRuling(since, action, () => ({ condition }));
      };

      const isTapped =
        input.presence !== null && chosen.isFreshTap(input.presence, input.inputDigest);

      const answer = input.check.kind === 'answer' ? input.check.presence : null;
      const isAnswerTapped = answer !== null && chosen.isFreshTap(answer, input.inputDigest);

      return pickConsent(chosen, {
        input,
        isTapped,
        isAnswerTapped,
        ruleRuling,
        uses,
        isBrought: chosen.isBrought(input.operation),
      });
    });
  };

  return {
    feature,
    policy,
  };
}

function collectConditionIssues(input: ChangeInput): readonly InvalidInput[] {
  if (input.kind !== 'write' && input.kind !== 'edit') {
    return [];
  }

  const condition = input.body.condition;

  if (condition === undefined) {
    return [];
  }

  const checked = checkCondition({ cel: condition, note: input.body.note });

  return checked.ok ? [] : [invalid(['body', 'condition'], `${checked.fault}: ${checked.detail}`)];
}

// change: the rule as it stands and as the change leaves it; null when the rule can't be read
function describeChange(input: ChangeInput, change: RuleChange | null) {
  const before =
    change === null || change.kind === 'write'
      ? []
      : [{ label: 'Before', value: JSON.stringify(change.before) }];

  return match(input)
    .with({ kind: 'write' }, (write) => ({
      sentence: `Add the rule ${write.body.name}, which says ${write.body.ruling}`,
      fields: [{ label: 'Rule', value: JSON.stringify(write.body) }],
    }))
    .with({ kind: 'edit' }, (edit) => ({
      sentence: `Change the rule ${edit.rule} to say ${edit.body.ruling}`,
      fields: [...before, { label: 'After', value: JSON.stringify(edit.body) }],
    }))
    .with({ kind: 'retire' }, (retire) => ({
      sentence: `Retire the rule ${retire.rule}`,
      fields: before,
    }))
    .with({ kind: 'restore' }, (restore) => ({
      sentence: `Restore the rule ${restore.rule}`,
      fields: before,
    }))
    .exhaustive();
}
