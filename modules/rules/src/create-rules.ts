import type {
  Actor,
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
import { versioned } from '@heynixie/versions';
import invariant from 'tiny-invariant';
import { buildChangeRule } from './change/build-change-rule.ts';
import { buildRuleHistory } from './change/build-rule-history.ts';
import { createRuleItems } from './change/create-rule-items.ts';
import { LATER_TIMES, READ_IMPACT } from './constants.ts';
import { buildTestRules } from './draft/build-test-rules.ts';
import { buildGrantRules } from './grant/build-grant-rules.ts';
import { buildOfferWorker } from './grant/build-offer-worker.ts';
import { buildTakeBackGrant } from './grant/build-take-back-grant.ts';
import { collectWiderPlaces } from './grant/collect-wider-places.ts';
import { PLACE_KINDS } from './grant/constants.ts';
import { createGrantOffers } from './grant/create-grant-offers.ts';
import { createGrants } from './grant/create-grants.ts';
import { parseGrantPlaces } from './grant/parse-grant-places.ts';
import type { GrantWiring } from './grant/types.ts';
import { buildLapseWorker } from './lapse/build-lapse-worker.ts';
import { buildEndMandate } from './mandate/build-end-mandate.ts';
import { buildListStanding } from './mandate/build-list-standing.ts';
import { buildProposeMandate } from './mandate/build-propose-mandate.ts';
import { MANDATE_OPENED_KIND } from './mandate/constants.ts';
import { createMandates } from './mandate/create-mandates.ts';
import { mandateNews } from './mandate/mandate-news.ts';
import { readRuleMandates } from './mandate/read-rule-mandates.ts';
import { renderCondition } from './mandate/render-condition.ts';
import { renderRuleWords } from './mandate/render-rule-words.ts';
import { toMandateMoment } from './mandate/to-mandate-moment.ts';
import { toRuleWords } from './mandate/to-rule-words.ts';
import { collectRuleIssues } from './match/collect-rule-issues.ts';
import { isLooserUse } from './match/is-looser-use.ts';
import { pickLimitsNaming } from './policy/pick-limits-naming.ts';
import { readCallerChain } from './policy/read-caller-chain.ts';
import { readNamesByShortID } from './policy/read-names-by-short-id.ts';
import type { NamedUse } from './policy/read-names-by-short-id.ts';
import { readPolicyRuling } from './policy/read-policy-ruling.ts';
import { readUses } from './policy/read-uses.ts';
import { readWordsZone } from './policy/read-words-zone.ts';
import type { CardOffer, ConsentOptions, ListKeeper } from './policy/types.ts';
import { collectNamedUses } from './propose/collect-named-uses.ts';
import { buildAnswersProjection } from './schema/build-answers-projection.ts';
import { buildGrantOffersMigration } from './schema/build-grant-offers-migration.ts';
import { buildGrantOffersProjection } from './schema/build-grant-offers-projection.ts';
import { buildLapsesMigration } from './schema/build-lapses-migration.ts';
import { buildLapsesProjection } from './schema/build-lapses-projection.ts';
import { buildMandateRulesMigration } from './schema/build-mandate-rules-migration.ts';
import { buildMandateRulesProjection } from './schema/build-mandate-rules-projection.ts';
import { buildMandatesMigration } from './schema/build-mandates-migration.ts';
import { buildMandatesProjection } from './schema/build-mandates-projection.ts';
import { buildSuggestionsMigration } from './schema/build-suggestions-migration.ts';
import { buildSuggestionsProjection } from './schema/build-suggestions-projection.ts';
import { buildTaskRuleCardsMigration } from './schema/build-task-rule-cards-migration.ts';
import { buildTaskRulesMigration } from './schema/build-task-rules-migration.ts';
import { buildTaskRulesProjection } from './schema/build-task-rules-projection.ts';
import { listInputSchema, listOutputSchema } from './schema/constants.ts';
import type { LaterTimes } from './schema/constants.ts';
import { ruleBodySchema } from './schema/rule-body-schema.ts';
import type { RulesScope, RulesTables } from './schema/rules-tables.ts';
import { buildSuggestRule } from './suggest/build-suggest-rule.ts';
import { ANSWER_KEPT_KIND, DAY_MS, DROP_EVERY_MS } from './suggest/constants.ts';
import { runSuggestRound } from './suggest/run-suggest-round.ts';
import type { SuggestOptions, SuggestionDeps } from './suggest/types.ts';
import { writeAnswer } from './suggest/write-answer.ts';
import { writeOldAnswersDropped } from './suggest/write-old-answers-dropped.ts';
import { readEffects } from './tables/read-effects.ts';
import { readNoteWriters } from './tables/read-note-writers.ts';
import { readWriters } from './tables/read-writers.ts';
import type { InstalledNames, ListedRule, NoteWriter, RuleBody, UseNames } from './types.ts';
import { buildReadLaterTimes } from './waiting/build-read-later-times.ts';
import { pickWaiting } from './waiting/pick-waiting.ts';
import type { WaitingRead } from './waiting/pick-waiting.ts';

export interface RulesOptions {
  // the longest a mandate may last
  readonly maxMandateHours: number;

  // What reads the grant a card offers rules for, or null in an app that offers none. An app says so
  // itself, because every card would otherwise answer that nothing has that ID.
  readonly grants: GrantWiring | null;
  readonly consent: ConsentOptions;

  // Each actor that delegated the work, with the cause it delegated under, or null when the chain
  // can't be resolved. Read again for every check. A host given readIsWorkResolved holds such work,
  // and the policy refuses it otherwise. Left out, no action is delegated.
  readonly readCallers?: WiredReadPort<
    [work: { readonly actor: Pick<Actor, 'id'>; readonly cause: readonly SubjectRef[] }],
    readonly Pick<PolicyInput, 'actor' | 'cause'>[] | null
  >;

  // The actor whose ask and deny rules bind the named actor too, such as your first assistant for an
  // agent you added later, or null. Its allow rules never cover the named actor. Left out, no actor
  // is bound by another's rules.
  readonly readCeiling?: WiredReadPort<[actorID: string], string | null>;

  // Whether the app shipped a note's words, so that they read as nixie's in a rule under your name.
  // Left out, the app ships none.
  readonly isShippedNote?: (note: string) => boolean;

  // the keeper of each list of places a rule can name, such as @known for the places the user knows
  readonly placeLists?: Readonly<Record<`@${string}`, ListKeeper>>;

  // each kind of place that a task may list; left out, addresses, sites and payment frames
  readonly placeKinds?: readonly string[];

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

  // the thread that hears when a mandate starts and ends; left out, nobody does
  readonly news?: { readonly threadID: string };
}

// The rules feature: each rule a versioned item with no undo, its operations, and the policy the
// distribution hands the kernel. One per host.
export function createRules(options: RulesOptions) {
  const maxMandateHours = options.maxMandateHours;
  const consent = options.consent;
  const placeLists = options.placeLists ?? {};
  const readZone = options.readZone;
  const news = options.news ?? null;

  const core = versioned<RulesTables>()({
    owner: 'rules',
    type: 'rule',
    body: ruleBodySchema,
    undo: false,
  });

  const items = createRuleItems(core, options.isShippedNote ?? (() => false));

  const kit = defineFeature<RulesTables>()({
    name: 'rules',
    subjects: {
      rule: { shortIDPrefix: 'rul', forget: 'widens' },
      answer: { shortIDPrefix: 'ans', forget: 'plain' },
      suggestion: { shortIDPrefix: 'sug', forget: 'plain' },
      mandate: { shortIDPrefix: 'man', forget: 'plain' },
      'grant-offer': { shortIDPrefix: 'ofr', forget: 'plain' },
    },
    migrations: [
      ...core.migrations,
      buildLapsesMigration(),
      buildMandateRulesMigration(),
      buildTaskRulesMigration(),
      buildSuggestionsMigration(),
      buildMandatesMigration(),
      buildTaskRuleCardsMigration(),
      buildGrantOffersMigration(),
    ],
    uses: news === null ? {} : { messages: threads.messages.use({ 'mandate-news': mandateNews }) },
  });

  const readUseNames = kit.policyPort(async (tx): Promise<UseNames> => {
    const named = await options.readNamedUses?.(tx.wired, null);

    return readNamesByShortID(named ?? [], tx.readShortID);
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
    const stored: ListedRule[] = [];

    const heads = await items.list(tx, { state });

    const reads = await core.readMany(
      tx,
      heads.map((head) => head.item),
    );

    const writers = await readWriters(
      tx,
      heads.map((head) => head.item.id),
    );

    for (const [index, head] of heads.entries()) {
      const read = reads[index];
      const writerID = writers.get(head.item.id);

      invariant(read !== undefined, 'a batch holds a read for each rule it was given');
      invariant(writerID !== undefined, 'a rule in the list was written by someone');

      const base = {
        item: head.item,
        shortID: head.shortID,
        version: head.version,
        state: head.state,
        changedSeq: head.changedSeq,
        writerID,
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

  const grants = createGrants({
    consent,
    items,
    placeLists,
    readActiveRules: (tx) => readStoredRules(tx, 'active'),
    readEffects,
    readZone,
    readUseNames,
    writeRule,
    writeRestoredOffer: async (tx, subject, restored) => {
      const grant = await options.grants?.read(tx.wired, subject);

      if (grant !== undefined && grant !== null) {
        await offers.writeRestoredOffer(tx, subject, grant, restored);
      }
    },
  });

  const offers = createGrantOffers({ readProposal: grants.readProposal, readEffects, consent });
  const messages = 'messages' in kit.uses ? kit.uses.messages : null;

  const mandates = createMandates({
    readInForce: async (tx) => {
      const heads = await items.list(tx, { state: 'active' });

      return new Map(heads.map((head) => [head.item.id, head.version]));
    },
    tellNews: async (wired, told) => {
      if (messages === null || news === null) {
        return;
      }

      await messages.deliver(wired, news.threadID, 'mandate-news', {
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
    readShownUses: kit.policyPort(async (tx, shown: readonly SubjectRef[]) => {
      const uses = await readUses(shown, tx.readShortID);

      return collectNamedUses(uses, consent.leftOutOfOfferedRules);
    }),
    readActiveRules: (tx) => readStoredRules(tx, 'active'),
    writeRule,
    ...(options.readCeiling === undefined ? {} : { readCeiling: options.readCeiling }),
  };

  const operations = {
    'rules.propose-mandate': kit.operation(
      buildProposeMandate({
        maxHours: maxMandateHours,
        you: consent.you,
        readZone,
        readUseNames,
        writeRule,
        writeOpened: mandates.writeOpened,
      }),
    ),

    'rules.end-mandate': kit.operation(buildEndMandate({ items, writeEnded: mandates.writeEnded })),

    'rules.suggest': kit.operation(buildSuggestRule({ readZone, readUseNames, writeRule })),

    'rules.list-standing': kit.operation(
      buildListStanding({
        you: consent.you,
        items,
        readZone,
        readUseNames,
        readActiveRules: (tx) => readStoredRules(tx, 'active'),
      }),
    ),

    'rules.list': kit.operation({
      // Only the user lists every rule, and the assistant's own list has the shorter name.
      toolName: 'rules_list_all',
      description:
        'Lists the rules that decide which actions run, ask or are refused, with each rule in words, its version and anything that keeps it from being checked.',
      input: listInputSchema,
      output: listOutputSchema,
      impact: () => READ_IMPACT,
      describe: () => ({ sentence: 'List the rules', fields: [] }),
      apply: async (tx, input) => {
        const stored = await readStoredRules(tx, input.state ?? 'active');
        const zone = await readWordsZone(readZone, tx.wired);
        const useNames = await readUseNames(tx.wired);

        const names = readNames(tx.wired);

        const mandateIDs = await readRuleMandates(tx, stored);
        const noteWriters = await readNoteWriters(tx, stored, { you: consent.you, items });

        return done(
          stored.map((rule) => ({
            rule: rule.shortID,
            item: rule.item.id,
            version: rule.version,
            state: rule.state,
            atMs: rule.atMs,
            body: rule.body,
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
                  }),
            mandateID: mandateIDs.get(rule.item.id) ?? null,
          })),
        );
      },
    }),

    'rules.read-later-times': kit.operation(buildReadLaterTimes(options.laterTimes ?? LATER_TIMES)),

    'rules.history': kit.operation(buildRuleHistory(items)),

    'rules.change': kit.operation(
      buildChangeRule({ you: consent.you, items, mandates, readZone, readUseNames }),
    ),

    'rules.grant': kit.operation(
      buildGrantRules({
        readGrant: options.grants?.read ?? (() => Promise.resolve(null)),
        readChanges: grants.readChanges,
        writeChange: grants.writeChange,
        writeOffersClosed: offers.writeOffersClosed,
        readZone,
        readUseNames,
      }),
    ),

    'rules.take-back-grant': kit.operation(
      buildTakeBackGrant({ writeTakenBack: grants.writeTakenBack }),
    ),

    'rules.test': kit.operation(
      buildTestRules({
        consent,
        placeLists,
        readZone,
        readUseNames,
        readNames,
        items,
        readActiveRules: (tx) => readStoredRules(tx, 'active'),
        ...(options.readCeiling === undefined ? {} : { readCeiling: options.readCeiling }),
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
    kit.worker(buildOfferWorker()),
  ];

  const feature = kit.feature({
    about: 'ask {{ owner.name }} to let you do more, such as allow a kind of action for a while.',
    operations,
    projections: [
      core.projection,
      buildLapsesProjection(),
      buildMandateRulesProjection(),
      buildTaskRulesProjection(),
      buildAnswersProjection(),
      buildSuggestionsProjection(),
      buildMandatesProjection(),
      buildGrantOffersProjection(),
    ],
    workers,
  });

  const policy = kit.policy(async (input, tx) => {
    // Your own action is judged by no rule.
    const isRuled = input.actor.id !== consent.you;
    const stored = isRuled ? await readStoredRules(tx, 'active') : [];

    return readPolicyRuling(tx, input, stored, options);
  });

  return {
    feature,
    policy,

    // What the host asks before anything of a piece of work goes on.
    readIsWorkResolved: async (
      wired: WiredRead,
      work: Parameters<NonNullable<RulesOptions['readCallers']>>[1],
    ): Promise<boolean> => (await readCallerChain(wired, work, options)) !== null,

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

    // The words of each of your rules that asks or refuses by naming the actor, for the card that adds
    // an actor which those rules bind too.
    readLimitsNaming: kit.readPort(async (tx, actorID: string): Promise<readonly string[]> => {
      const stored = await readStoredRules(tx, 'active');
      const zone = await readWordsZone(readZone, tx.wired);
      const names = await readUseNames(tx.wired);

      return pickLimitsNaming(stored, actorID, tx.nowMs).map((body) => {
        const words = renderRuleWords(body, zone, 'plain', names);
        const condition = body.condition;

        return condition === undefined
          ? words
          : `${words} Condition: ${renderCondition({ condition, note: body.note })}`;
      });
    }),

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

    // Has nixie open a card with the rules that would let the subject run without asking, and gives them
    // in words, or null when no rule is due. It writes none of the rules. A later offer for the same
    // subject closes the card of the one before it.
    offerGrant: kit.port(offers.writeOffer),

    // Takes back what a yes to the subject's card added, once the subject has ended, and closes a card
    // that still waits.
    takeBackGrant: kit.port(async (tx, subject: SubjectRef) => {
      await offers.writeOffersClosed(tx, subject);
      await grants.writeTakenBack(tx, { subject });
    }),

    // Takes out of the subject's rules each tool and place that it no longer has, and adds nothing.
    trimGrant: kit.port(grants.writeTrimmed),

    // Each place that a grant asks for, in the one form that rules compare, or why one is no place.
    parseGrantPlaces: (lines: readonly string[]) =>
      parseGrantPlaces(lines, {
        placeLists: new Set(Object.keys(placeLists)),
        kinds: new Set(options.placeKinds ?? PLACE_KINDS),
      }),

    // The places asked for that other places don't cover, both as parseGrantPlaces gives them.
    collectWiderPlaces,
  };
}
