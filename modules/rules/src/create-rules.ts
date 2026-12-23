import type {
  InvalidInput,
  PolicyInput,
  ReadTx,
  SubjectRef,
  WiredRead,
  WiredReadPort,
  WriteTx,
} from '@heynixie/kernel';
import { defineFeature, done, invalid, parseImpactPlaces, refuse } from '@heynixie/kernel';
import { versioned } from '@heynixie/versions';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { isWidening } from './change/is-widening.ts';
import type { RuleChange } from './change/is-widening.ts';
import { renderChange } from './change/render-change.ts';
import { checkCondition } from './condition/check-condition.ts';
import { LAPSE_EVERY_MS, RULE_LAPSED_KIND } from './constants.ts';
import { collectDraftRules } from './draft/collect-draft-rules.ts';
import { buildGrantTask } from './grant/build-grant-task.ts';
import { createTaskGrants } from './grant/create-task-grants.ts';
import type { RuledTask } from './grant/types.ts';
import { buildListStanding } from './mandate/build-list-standing.ts';
import { buildProposeMandate } from './mandate/build-propose-mandate.ts';
import { collectRuleIssues } from './match/collect-rule-issues.ts';
import { isLooserUse } from './match/is-looser-use.ts';
import { pickRuling } from './match/pick-ruling.ts';
import type { RulesRuling } from './match/pick-ruling.ts';
import { buildOfferedAsk } from './policy/build-offered-ask.ts';
import { collectRulesSince } from './policy/collect-rules-since.ts';
import { pickAlwaysAsk } from './policy/pick-always-ask.ts';
import { pickConsent } from './policy/pick-consent.ts';
import { readCardOffers } from './policy/read-card-offers.ts';
import { readConditionZone } from './policy/read-condition-zone.ts';
import { readContacts } from './policy/read-contacts.ts';
import { readPlaces } from './policy/read-places.ts';
import { readUses } from './policy/read-uses.ts';
import { toConditionInput, toRuledAction } from './policy/to-ruled-action.ts';
import type { CardOffer, ConsentOptions, ListKeeper } from './policy/types.ts';
import { buildLapsesMigration } from './schema/build-lapses-migration.ts';
import { buildLapsesProjection } from './schema/build-lapses-projection.ts';
import { buildMandateRulesMigration } from './schema/build-mandate-rules-migration.ts';
import { buildMandateRulesProjection } from './schema/build-mandate-rules-projection.ts';
import { buildTaskRulesMigration } from './schema/build-task-rules-migration.ts';
import { buildTaskRulesProjection } from './schema/build-task-rules-projection.ts';
import {
  changeInputSchema,
  changeOutputSchema,
  changeRefusalSchema,
  historyOutputSchema,
  listInputSchema,
  listOutputSchema,
  missingSchema,
  ruleIDSchema,
  testInputSchema,
  testOutputSchema,
} from './schema/constants.ts';
import type { ChangeInput } from './schema/constants.ts';
import { ruleBodySchema } from './schema/rule-body-schema.ts';
import type { RulesScope, RulesTables } from './schema/rules-tables.ts';
import { readRuleRef } from './tables/read-rule-ref.ts';
import type { InstalledNames, RuleBody, RuledAction, StoredRule } from './types.ts';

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
  readonly maxMandateHours: number;

  // The task whose rules a card offers, by its ID, or null for no such task or one that has ended.
  // Left out, no task has rules of its own.
  readonly readTask?: WiredReadPort<[taskID: string], RuledTask | null>;
  readonly consent: ConsentOptions;

  // the keeper of each list of places a rule can name, such as @known for the places the user knows
  readonly placeLists?: Readonly<Record<`@${string}`, ListKeeper>>;

  // What else a card can do about the action it asks about, such as marking a place known.
  readonly cardOffers?: WiredReadPort<[asked: PolicyInput], readonly CardOffer[]>;

  // the zone your local time reads in, for a condition, a mandate's end and the words of both
  readonly readZone: WiredReadPort<[], string>;
}

export function createRules(options: RulesOptions) {
  const maxMandateHours = options.maxMandateHours;
  const consent = options.consent;
  const placeLists = options.placeLists ?? {};
  const readZone = options.readZone;

  const items = versioned<RulesTables>()({
    owner: 'rules',
    type: 'rule',
    body: ruleBodySchema,
    undo: false,
  });

  const kit = defineFeature<RulesTables>()({
    name: 'rules',
    subjects: { rule: { shortIDPrefix: 'rul' } },
    migrations: [
      ...items.migrations,
      buildLapsesMigration(),
      buildMandateRulesMigration(),
      buildTaskRulesMigration(),
    ],
  });

  // What a rule's names are checked against, for the issues you see beside it.
  const readNames = (wired: WiredRead): InstalledNames => {
    const installed = wired.readInstalled();

    return {
      // an operation that declares effects is known by them alone; a bare one is its own effect
      effects: new Set([
        ...installed.operations.flatMap((listed): readonly string[] =>
          listed.effects.length === 0 ? [listed.operation] : listed.effects,
        ),

        // work with no action, such as a poll, which a rule names as an effect
        ...installed.works,
      ]),
      placeLists: new Set(Object.keys(placeLists)),
      causeTypes: installed.subjectTypes,
    };
  };

  const readStoredRules = async (
    tx: ReadTx<RulesScope>,
    state: 'active' | 'retired' | 'any',
  ): Promise<readonly ListedRule[]> => {
    const installed = readNames(tx.wired);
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
        const issues = collectRuleIssues(read.item.body, installed);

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

  const writeRule = async (tx: WriteTx<RulesScope>, body: RuleBody) => {
    const written = await items.write(tx, body);

    // The mandate's check keeps the title a rule name, so only a bug writes no rule.
    invariant(written.kind === 'applied', `a new rule was ${written.kind}, not written`);

    return written.item;
  };

  const grants = createTaskGrants({
    items,
    readActiveRules: (tx) => readStoredRules(tx, 'active'),
    readEffects,
    readZone,
    writeRule,
  });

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

        return renderChange(input, change);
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

    'rules.grant-task': kit.operation(
      buildGrantTask({
        readTask: options.readTask ?? (() => Promise.resolve(null)),
        readChanges: grants.readChanges,
        writeChange: grants.writeChange,
        readZone,
      }),
    ),

    'rules.test': kit.operation({
      description:
        'Shows how the rules in force, and the rules with a draft in place, would decide one action, without running it or changing a rule. An action that always asks reads as asking whatever the rules allow.',
      input: testInputSchema,
      output: testOutputSchema,
      refusal: missingSchema,
      check: (input) => collectPlaceIssues(input.action.impact),
      impact: () => READ_IMPACT,
      describe: (input) => ({
        sentence: `Test a draft of the rule ${input.draft.body.name} on ${input.action.operation}`,
        fields: [],
      }),
      apply: async (tx, input) => {
        const stored = await readStoredRules(tx, 'active');

        const issues = collectRuleIssues(input.draft.body, readNames(tx.wired));
        const draft = { rule: input.draft.rule ?? null, body: input.draft.body };
        const drafted = collectDraftRules(stored, draft, issues, tx.nowMs);

        if (drafted === null) {
          return refuse({ code: 'missing' as const });
        }

        const marked = readListed(tx.wired, input.action.operation)?.content;
        const tested = input.action.impact;
        const places = parseTestedPlaces(tested);

        invariant(places.kind === 'parsed', 'the check refused a place that does not parse');

        const action: RuledAction = {
          operation: input.action.operation,
          actorID: input.action.actorID,
          effects: readEffects(tx.wired, input.action.operation),
          cause: input.action.cause ?? [],
          impact: {
            changesData: tested.changesData,
            undoable: tested.undoable,
            widensAccess: tested.widensAccess,
            destinations: await readPlaces(tx.wired, places.destinations, placeLists),
            contacts: await readContacts(tx.wired, places.contacts, placeLists),
            ...(tested.uses === undefined ? {} : { uses: tested.uses }),
            ...(tested.price === undefined ? {} : { price: tested.price }),
          },
          input: input.action.input,
          contentArgs: marked === undefined || marked === null ? 'all' : new Set(marked),
          atMs: tx.nowMs,
          zone: await readConditionZone(readZone, tx.wired),
        };

        const condition = toConditionInput(action);

        const always =
          action.actorID === consent.you
            ? null
            : pickAlwaysAsk(consent, { ...action, widensAccess: tested.widensAccess });

        const decide = (inForce: readonly StoredRule[]): RulesRuling => {
          const ruled = pickRuling(inForce, action, () => ({ condition }));

          return always === null || ruled.kind === 'deny'
            ? ruled
            : { kind: 'ask', text: always, credits: [] };
        };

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
            input.action.actorID === consent.you ? [...issues, OWN_ACTION_ISSUE] : [...issues],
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
    projections: [
      items.projection,
      buildLapsesProjection(),
      buildMandateRulesProjection(),
      buildTaskRulesProjection(),
    ],
    workers: [lapses],
  });

  const policy = kit.policy(async (input, tx) => {
    // Your own action and an answer are judged by no rule.
    const isRuled = input.actor.id !== consent.you && input.check.kind !== 'answer';
    const stored = isRuled ? await readStoredRules(tx, 'active') : [];
    const hasCondition = stored.some((rule) => rule.body?.condition !== undefined);

    const places = await readPlaces(tx.wired, input.impact.destinations, placeLists);
    const contacts = await readContacts(tx.wired, input.impact.contacts, placeLists);
    const uses = await readUses(input.impact.uses ?? [], tx.readShortID);

    const zone = hasCondition ? await readConditionZone(readZone, tx.wired) : null;
    const action = toRuledAction(input, zone, { places, contacts, uses });
    const condition = toConditionInput(action);
    const listed = readListed(tx.wired, input.operation);

    const ruling = pickConsent(consent, {
      input,
      ruleRuling: (latestAfterMs) =>
        pickRuling(collectRulesSince(stored, action, latestAfterMs), action, () => ({ condition })),
      uses,
      pins: listed?.pins ?? {},
      isBrought: listed?.broughtBy !== undefined,
    });

    // Nobody sees a question from work with no action.
    if (ruling.kind !== 'ask' || input.check.kind === 'reach') {
      return ruling;
    }

    const offers = await readCardOffers(options.cardOffers, tx.wired, input);

    return buildOfferedAsk(ruling, offers);
  });

  return {
    feature,
    policy,

    // Whether nixie would let more through for some action that uses the second thing in place of the
    // first, so moving something from one group to the other widens access.
    isWider: kit.policyPort(async (tx, from: SubjectRef, to: SubjectRef) => {
      const stored = await readStoredRules(tx, 'active');
      const [before, after] = await readUses([from, to], tx.readShortID);

      invariant(before !== undefined && after !== undefined, 'each thing reads as one use');

      return stored.some(
        (rule) =>
          rule.body !== null &&
          (rule.body.expiresAtMs === undefined || tx.nowMs < rule.body.expiresAtMs) &&
          isLooserUse(rule.body, before, after),
      );
    }),

    // The rules that would let the task run without asking now, in words. It writes none of them.
    readTaskProposal: kit.readPort(grants.readProposal),

    // Takes back what a yes to the task's card added, once the task has ended.
    takeBackTask: kit.port(grants.writeTakenBack),
  };
}

function readEffects(wired: WiredRead, operation: string): readonly string[] {
  const effects = readListed(wired, operation)?.effects ?? [];

  return effects.length === 0 ? [operation] : effects;
}

function readListed(wired: WiredRead, operation: string) {
  return wired.readInstalled().operations.find((listed) => listed.operation === operation);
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

type TestedImpact = z.output<typeof testInputSchema>['action']['impact'];

function collectPlaceIssues(impact: TestedImpact): readonly InvalidInput[] {
  const places = parseTestedPlaces(impact);

  return places.kind === 'invalid'
    ? [invalid(['action', 'impact', 'contacts'], places.reason)]
    : [];
}

// The places as the kernel hands them to the policy, except that no contacts written means none.
function parseTestedPlaces(impact: TestedImpact) {
  return parseImpactPlaces({
    destinations: impact.destinations,
    contacts: impact.contacts ?? [],
  });
}
