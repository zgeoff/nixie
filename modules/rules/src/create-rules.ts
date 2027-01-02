import type {
  ActionID,
  AnsweredAsk,
  KernelPorts,
  PolicyInput,
  ReadTx,
  SubjectRef,
  WiredRead,
  WiredReadPort,
  WriteTx,
} from '@heynixie/kernel';
import { defineFeature, done } from '@heynixie/kernel';
import { threads } from '@heynixie/threads';
import type { ReadActionThread } from '@heynixie/threads';
import { versioned } from '@heynixie/versions';
import { toTagged } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { collectWorkerIDs } from './callers/collect-worker-ids.ts';
import { readCallers } from './callers/read-callers.ts';
import type { CallerSource } from './callers/read-callers.ts';
import { toShownRule } from './callers/to-shown-rule.ts';
import { toStoredRule } from './callers/to-stored-rule.ts';
import { buildChangeRule } from './change/build-change-rule.ts';
import { buildRuleHistory } from './change/build-rule-history.ts';
import { createArchivedRules } from './change/create-archived-rules.ts';
import { createRuleItems } from './change/create-rule-items.ts';
import { upgradeEffects } from './change/upgrade-effects.ts';
import type { ConvertEffects } from './change/upgrade-effects.ts';
import { LATER_TIMES, READ_IMPACT } from './constants.ts';
import { buildTestRules } from './draft/build-test-rules.ts';
import { collectWiderPlaces } from './grant/collect-wider-places.ts';
import { parseGrantPlaces } from './grant/parse-grant-places.ts';
import { buildLapseWorker } from './lapse/build-lapse-worker.ts';
import { buildEndMandate } from './mandate/build-end-mandate.ts';
import { buildListStanding } from './mandate/build-list-standing.ts';
import { buildProposeMandate } from './mandate/build-propose-mandate.ts';
import { MANDATE_OPENED_KIND } from './mandate/constants.ts';
import { createMandates } from './mandate/create-mandates.ts';
import { mandateNews } from './mandate/mandate-news.ts';
import { readRuleMandates } from './mandate/read-rule-mandates.ts';
import { toMandateMoment } from './mandate/to-mandate-moment.ts';
import { toRuleWords } from './mandate/to-rule-words.ts';
import { collectRuleIssues } from './match/collect-rule-issues.ts';
import { isLooserUse } from './match/is-looser-use.ts';
import { readNamesByShortID } from './policy/read-names-by-short-id.ts';
import type { NamedUse } from './policy/read-names-by-short-id.ts';
import { readPolicyRuling } from './policy/read-policy-ruling.ts';
import { readUses } from './policy/read-uses.ts';
import { readWordsZone } from './policy/read-words-zone.ts';
import type { CardOffer, ConsentOptions, ListKeeper } from './policy/types.ts';
import { buildAnswersProjection } from './schema/build-answers-projection.ts';
import { buildLapsesMigration } from './schema/build-lapses-migration.ts';
import { buildLapsesProjection } from './schema/build-lapses-projection.ts';
import { buildMandateRulesMigration } from './schema/build-mandate-rules-migration.ts';
import { buildMandateRulesProjection } from './schema/build-mandate-rules-projection.ts';
import { buildMandatesMigration } from './schema/build-mandates-migration.ts';
import { buildMandatesProjection } from './schema/build-mandates-projection.ts';
import { buildSuggestionsMigration } from './schema/build-suggestions-migration.ts';
import { buildSuggestionsProjection } from './schema/build-suggestions-projection.ts';
import {
  listEffectsInputSchema,
  listEffectsOutputSchema,
  listInputSchema,
  listOutputSchema,
} from './schema/constants.ts';
import type { LaterTimes } from './schema/constants.ts';
import { ruleBodySchema } from './schema/rule-body-schema.ts';
import type { RulesScope, RulesTables } from './schema/rules-tables.ts';
import { buildSuggestRule } from './suggest/build-suggest-rule.ts';
import { ANSWER_KEPT_KIND, DAY_MS, DROP_EVERY_MS } from './suggest/constants.ts';
import { runSuggestRound } from './suggest/run-suggest-round.ts';
import type { SuggestOptions, SuggestionDeps } from './suggest/types.ts';
import { writeAnswer } from './suggest/write-answer.ts';
import { writeOldAnswersDropped } from './suggest/write-old-answers-dropped.ts';
import { collectEffectOperations } from './tables/collect-effect-operations.ts';
import { readNoteWriters } from './tables/read-note-writers.ts';
import type {
  Callers,
  InstalledNames,
  ListedRule,
  NoteWriter,
  RuleBody,
  RuleInput,
  UseNames,
} from './types.ts';
import { buildReadLaterTimes } from './waiting/build-read-later-times.ts';
import { pickWaiting } from './waiting/pick-waiting.ts';
import type { WaitingRead } from './waiting/pick-waiting.ts';

export interface RulesOptions {
  readonly consent: ConsentOptions;

  // Outside these places, this actor needs a rule that covers where it goes or what it does.
  readonly readPlaceScope?: WiredReadPort<[actorID: string], readonly string[] | null>;

  // the agents and the other callers that a rule can name; left out, a rule names none
  readonly callers?: CallerSource;

  // each names no agent, because an install has none to name
  readonly starterRules?: readonly RuleInput[];

  // Whether the app shipped a note's words, so that they read as nixie's in a rule under your name.
  // Left out, the app ships none.
  readonly isShippedNote?: (note: string) => boolean;

  // the keeper of each list of places a rule can name, such as @known for the places the user knows
  readonly placeLists?: Readonly<Record<`@${string}`, ListKeeper>>;

  // What else a card can do about the action it asks about, such as marking a place known.
  readonly cardOffers?: WiredReadPort<[asked: PolicyInput], readonly CardOffer[]>;

  // the zone your local time reads in, for a condition, a mandate's end and the words of both
  readonly readZone: WiredReadPort<[], string>;

  // The things that a rule's words call by name in place of the ID, such as each group of accounts.
  // Left out, each thing reads as its ID.
  readonly readNamedUses?: WiredReadPort<[readonly SubjectRef[] | null], readonly NamedUse[]>;

  // when several alike approvals suggest a rule; left out, nixie suggests none
  readonly suggest?: SuggestOptions;

  // the times a card offers when you put it off; left out, an hour, 18:00 and 08:00
  readonly laterTimes?: LaterTimes;

  // how the feature reads the cards that wait, and the operations whose cards never count, such as the
  // one that would tell you of them; left out, nothing waits
  readonly waiting?: {
    readonly readQuestions: KernelPorts['readWaitingQuestions'];
    readonly leavesOut: readonly string[];
  };

  // the thread that an action came from, which hears when the mandate it proposed starts and ends;
  // left out, nobody does
  readonly readActionThread?: ReadActionThread;
}

// The rules feature: each rule a versioned item with no undo, its operations, and the policy the
// distribution hands the kernel. One per host.
export function createRules(options: RulesOptions) {
  const consent = options.consent;
  const placeLists = options.placeLists ?? {};
  const readZone = options.readZone;
  const readActionThread = options.readActionThread ?? null;

  const starterRules = (options.starterRules ?? []).map((rule) => {
    const stored = toStoredRule(rule, { agents: [], system: options.callers?.system ?? [] });

    invariant(
      stored.unknown.agents.length === 0 && stored.unknown.system.length === 0,
      'a starter rule names only callers that are no agent',
    );

    return stored.body;
  });

  const core = versioned<RulesTables>()({
    owner: 'rules',
    type: 'rule',
    body: ruleBodySchema,
    undo: false,
  });

  const items = createRuleItems(core, options.isShippedNote ?? (() => false));

  const archived = createArchivedRules({
    readVersion: (tx, id, version) => core.read(tx, { type: 'rules.rule', id }, version),
  });

  const kit = defineFeature<RulesTables>()({
    name: 'rules',
    subjects: {
      rule: { shortIDPrefix: 'rul', forget: 'widens' },
      answer: { shortIDPrefix: 'ans', forget: 'plain' },
      suggestion: { shortIDPrefix: 'sug', forget: 'plain' },
      mandate: { shortIDPrefix: 'man', forget: 'plain' },
    },
    migrations: [
      ...core.migrations,
      buildLapsesMigration(),
      buildMandateRulesMigration(),
      buildSuggestionsMigration(),
      buildMandatesMigration(),
    ],
    uses:
      readActionThread === null
        ? {}
        : { messages: threads.messages.use({ 'mandate-news': mandateNews }) },
  });

  const readUseNames = kit.policyPort(async (tx): Promise<UseNames> => {
    const named = await options.readNamedUses?.(tx.wired, null);

    return readNamesByShortID(named ?? [], tx.readShortID);
  });

  const readRuleCallers = kit.policyPort((tx) => readCallers(tx, options.callers));

  // What a rule's names are checked against, for the issues you see beside it.
  const readNames = (wired: WiredRead, callers: Callers): InstalledNames => {
    const installed = wired.readInstalled();

    return {
      effects: new Set(collectEffectOperations(installed).keys()),
      placeLists: new Set(Object.keys(placeLists)),
      causeTypes: installed.subjectTypes,
      actorIDs: new Set([
        ...[...callers.agents, ...callers.system].map((one) => one.actorID),
        ...collectWorkerIDs(installed),
      ]),
    };
  };

  const readStoredRules = async (
    tx: ReadTx<RulesScope>,
    state: 'active' | 'retired' | 'any',
  ): Promise<readonly ListedRule[]> => {
    const stored: ListedRule[] = [];

    const heads = await items.list(tx, { state });

    const reads = await core.readMany(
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
        changedSeq: head.changedSeq,
      };

      if (read.kind === 'found') {
        stored.push({
          ...base,
          atMs: read.item.atMs,
          body: read.item.body,
          damage: null,
        });
      } else if (read.kind === 'damaged') {
        stored.push({
          ...base,
          atMs: head.changedAtMs,
          body: null,
          damage: read.detail,
        });
      }
    }

    return stored;
  };

  const writeRule = async (tx: WriteTx<RulesScope>, body: RuleBody, noteBy?: NoteWriter) => {
    const written = await items.write(tx, body, noteBy);

    // The mandate's check keeps the title a rule name, so only a bug writes no rule.
    invariant(written.kind === 'applied', `a new rule was ${written.kind}, not written`);

    return written.item;
  };

  const messages = 'messages' in kit.uses ? kit.uses.messages : null;

  const mandates = createMandates({
    readInForce: async (tx) => {
      const heads = await items.list(tx, { state: 'active' });

      return new Map(heads.map((head) => [head.item.id, head.version]));
    },
    tellNews: async (wired, told) => {
      if (messages === null || readActionThread === null) {
        return;
      }

      const threadID = await readActionThread(wired, toTagged<ActionID>(told.actionID));

      if (threadID === null) {
        return;
      }

      await messages.deliver(wired, threadID, 'mandate-news', {
        key: `${told.mandateID}:${toMandateMoment(told.event)}`,
        value: {
          mandate: told.mandateID,
          event: told.event,
          title: told.title,
          expiresAtMs: told.expiresAtMs,
        },

        wake: false,
      });
    },
  });

  const suggesting: SuggestionDeps = {
    options: options.suggest ?? null,
    consent,
    placeLists,
    readZone,
    readUseNames,
    readCallers: readRuleCallers,
    readShownUses: kit.policyPort((tx, shown: readonly SubjectRef[]) =>
      readUses(shown, tx.readShortID),
    ),
    readActiveRules: (tx) => readStoredRules(tx, 'active'),
    writeRule,
  };

  const operations = {
    'rules.propose-mandate': kit.operation(
      buildProposeMandate({
        you: consent.you,
        readZone,
        readUseNames,
        readCallers: readRuleCallers,
        writeRule,
        writeOpened: mandates.writeOpened,
      }),
    ),

    'rules.end-mandate': kit.operation(buildEndMandate({ items, writeEnded: mandates.writeEnded })),

    'rules.suggest': kit.operation(
      buildSuggestRule({ readZone, readUseNames, readCallers: readRuleCallers, writeRule }),
    ),

    'rules.list-standing': kit.operation(
      buildListStanding({
        you: consent.you,
        items,
        readZone,
        readUseNames,
        readCallers: readRuleCallers,
        readActiveRules: (tx) => readStoredRules(tx, 'active'),
      }),
    ),

    'rules.list-effects': kit.operation({
      description:
        'Lists the effects a rule can match and the operations that can cause each one. Use it to check what a rule would cover. Background work can have an effect with no operation. Seeing an operation here does not mean you can run it.',
      input: listEffectsInputSchema,
      output: listEffectsOutputSchema,
      impact: () => READ_IMPACT,
      describe: () => ({ sentence: 'List the effects a rule can match', fields: [] }),
      apply: (tx) => {
        const grouped = collectEffectOperations(tx.wired.readInstalled());

        return done(
          Array.from(grouped, ([effect, names]) => ({
            effect,
            operations: [...names].toSorted(),
          })).toSorted((left, right) => left.effect.localeCompare(right.effect)),
        );
      },
    }),

    'rules.list': kit.operation({
      toolName: 'rules_list_all',
      description:
        'Lists the rules that decide which actions run, ask or are refused. Each entry includes its version, what the rule says and any issue with applying it. A rule still held by a mandate includes its mandateID for rules_end_mandate.',
      input: listInputSchema,
      output: listOutputSchema,
      impact: () => READ_IMPACT,
      describe: () => ({ sentence: 'List the rules', fields: [] }),
      apply: async (tx, input) => {
        const stored = await readStoredRules(tx, input.state ?? 'active');
        const zone = await readWordsZone(readZone, tx.wired);
        const useNames = await readUseNames(tx.wired);
        const callers = await readRuleCallers(tx.wired);

        const names = readNames(tx.wired, callers);

        const mandateIDs = await readRuleMandates(tx, stored);
        const noteWriters = await readNoteWriters(tx, stored, { you: consent.you, items });

        return done(
          stored.map((rule) => ({
            rule: rule.shortID,
            item: rule.item.id,
            version: rule.version,
            state: rule.state,
            atMs: rule.atMs,
            body: rule.body === null ? null : toShownRule(rule.body, callers),
            issues:
              rule.body === null
                ? [`it can't be read (${rule.damage ?? 'damaged'}), so every action asks`]
                : [...collectRuleIssues(rule.body, names)],
            words:
              rule.body === null
                ? null
                : toRuleWords(rule.body, {
                    zone,
                    noteBy: noteWriters.get(rule.item.id),
                    names: useNames,
                    callers,
                  }),
            mandateID: mandateIDs.get(rule.item.id) ?? null,
          })),
        );
      },
    }),

    'rules.read-later-times': kit.operation(buildReadLaterTimes(options.laterTimes ?? LATER_TIMES)),

    'rules.history': kit.operation(buildRuleHistory(items, readRuleCallers)),

    'rules.change': kit.operation(
      buildChangeRule({
        you: consent.you,
        items,
        mandates,
        readZone,
        readUseNames,
        readCallers: readRuleCallers,
      }),
    ),

    'rules.test': kit.operation(
      buildTestRules({
        consent,
        readPlaceScope: options.readPlaceScope,
        starterRules,
        placeLists,
        readZone,
        readUseNames,
        readCallers: readRuleCallers,
        readNames,
        items,
        readActiveRules: (tx) => readStoredRules(tx, 'active'),
      }),
    ),
  } as const;

  const workers = [
    kit.worker(buildLapseWorker((tx) => readStoredRules(tx, 'active'))),
    kit.worker({
      name: 'mandate-ends',
      runsWhileHeld: true,
      everyMs: DAY_MS,
      wakesOn: { kinds: [MANDATE_OPENED_KIND] },
      work: async (context) => ({
        nextAtMs: await context.write((tx) => mandates.writeExpired(tx)),
      }),
    }),
    kit.worker({
      name: 'drop-old-answers',
      runsWhileHeld: true,
      everyMs: DROP_EVERY_MS,
      work: (context) => context.write((tx) => writeOldAnswersDropped(tx, suggesting.options)),
    }),
    kit.worker({
      name: 'suggest-round',
      everyMs: DAY_MS,
      wakesOn: { kinds: [ANSWER_KEPT_KIND] },
      work: (context) => runSuggestRound(suggesting, context),
    }),
  ];

  const feature = kit.feature({
    about: 'read and test rules, propose changes, and start or end a mandate.',
    operations,
    projections: [
      core.projection,
      buildLapsesProjection(),
      buildMandateRulesProjection(),
      buildAnswersProjection(),
      buildSuggestionsProjection(),
      buildMandatesProjection(),
    ],
    inMemory: [archived.projection],
    workers,
  });

  const policy = kit.policy(async (input, tx) => {
    // Your own action is judged by no rule.
    const isRuled = input.actor.id !== consent.you;
    const stored = isRuled ? await readStoredRules(tx, 'active') : [];

    const effective = await archived.readForAttempts(tx, input, stored);

    return readPolicyRuling(tx, input, effective, { ...options, starterRules });
  });

  return {
    feature,
    policy,
    upgradeEffects: kit.port((tx, convert: ConvertEffects) => upgradeEffects(tx, items, convert)),
    parseGrantPlaces: (lines: readonly string[]) =>
      parseGrantPlaces(lines, {
        placeLists: new Set(Object.keys(placeLists)),
        kinds: new Set(['address', 'host', 'origin', 'payment-frame']),
      }),
    collectWiderPlaces,

    // Each card that waits for you, in the shape that notifications read.
    waiting: {
      wakesOn: ['kernel.question'],
      read: kit.readPort(async (tx): Promise<WaitingRead> => {
        const waiting = options.waiting;

        return waiting === undefined
          ? { items: [], nextAtMs: null }
          : pickWaiting({
              nowMs: tx.nowMs,
              questions: await waiting.readQuestions(tx.wired),
              leavesOut: waiting.leavesOut,
            });
      }),
    },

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

    // Hears each answer to a card that the rules raised, in the commit that takes it, and keeps what
    // may suggest a rule.
    recordAnswer: kit.port((tx, answered: AnsweredAsk) => writeAnswer(suggesting, tx, answered)),
  };
}
