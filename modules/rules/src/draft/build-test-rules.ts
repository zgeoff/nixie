import type { InvalidInput, Operation, ReadTx, WiredRead, WiredReadPort } from '@heynixie/kernel';
import { done, invalid, parseImpactPlaces, refuse } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import type { z } from 'zod';
import { findAskedActor } from '../callers/find-asked-actor.ts';
import { pickCallerRefusal } from '../callers/pick-caller-refusal.ts';
import type { CallerRefusal } from '../callers/pick-caller-refusal.ts';
import { toStoredRule } from '../callers/to-stored-rule.ts';
import type { RuleItems } from '../change/create-rule-items.ts';
import { pickNoteWriter } from '../change/pick-note-writer.ts';
import { READ_IMPACT } from '../constants.ts';
import type { RulesOptions } from '../create-rules.ts';
import { toRuleWords } from '../mandate/to-rule-words.ts';
import { collectRuleIssues } from '../match/collect-rule-issues.ts';
import { pickRuling } from '../match/pick-ruling.ts';
import type { RulesRuling } from '../match/pick-ruling.ts';
import { collectScopedRules } from '../policy/collect-scoped-rules.ts';
import { pickAlwaysAsk } from '../policy/pick-always-ask.ts';
import { pickScopedRuling } from '../policy/pick-scoped-ruling.ts';
import { readConditionZone } from '../policy/read-condition-zone.ts';
import { readContacts } from '../policy/read-contacts.ts';
import { readOutsidePlaces } from '../policy/read-outside-places.ts';
import { readPlaces } from '../policy/read-places.ts';
import { readWordsZone } from '../policy/read-words-zone.ts';
import { toConditionInput } from '../policy/to-ruled-action.ts';
import type { ConsentOptions, ListKeeper } from '../policy/types.ts';
import { testInputSchema, testOutputSchema, testRefusalSchema } from '../schema/constants.ts';
import type { RulesScope } from '../schema/rules-tables.ts';
import { readEffects } from '../tables/read-effects.ts';
import { readListed } from '../tables/read-listed.ts';
import { readNoteVersions } from '../tables/read-note-versions.ts';
import type {
  Callers,
  InstalledNames,
  RuleBody,
  RuledAction,
  StoredRule,
  UseNames,
} from '../types.ts';
import { collectDraftRules } from './collect-draft-rules.ts';

export interface TestRulesDeps {
  readonly consent: ConsentOptions;
  readonly readPlaceScope: RulesOptions['readPlaceScope'];
  readonly starterRules: readonly RuleBody[];
  readonly items: Pick<RuleItems, 'isShippedNote' | 'read'>;
  readonly placeLists: Readonly<Record<string, ListKeeper>>;
  readonly readZone: WiredReadPort<[], string>;
  readonly readUseNames: WiredReadPort<[], UseNames>;
  readonly readCallers: WiredReadPort<[], Callers>;
  readonly readNames: (wired: WiredRead, callers: Callers) => InstalledNames;
  readonly readActiveRules: (tx: ReadTx<RulesScope>) => Promise<readonly StoredRule[]>;
}

type TestInput = z.output<typeof testInputSchema>;

const OWN_ACTION_ISSUE =
  "the rules never decide your own actions, so these rulings don't apply to this one; only a change that widens access may need your tap";

// How the rules, as they stand and with a draft in place, would decide one action.
export function buildTestRules(
  deps: TestRulesDeps,
): Operation<
  RulesScope,
  TestInput,
  z.output<typeof testOutputSchema>,
  z.output<typeof testRefusalSchema>
> {
  const consent = deps.consent;
  const placeLists = deps.placeLists;

  return {
    description:
      'Shows how the rules in force, and the rules with a draft in place, would decide one action, without running it or changing a rule. An action that always asks reads as asking whatever the rules allow.',
    input: testInputSchema,
    output: testOutputSchema,
    refusal: testRefusalSchema,
    describeRefusal: (refusal) =>
      refusal.code === 'missing' ? 'No rule has that short ID.' : refusal.message,
    check: async (input, tx) => {
      const callers = await deps.readCallers(tx.wired);

      const unnamed = pickTestRefusal(input, consent.you, callers);

      return unnamed === null
        ? collectPlaceIssues(input.action.impact)
        : { kind: 'refused', refusal: unnamed };
    },
    impact: () => READ_IMPACT,
    describe: (input) => ({
      sentence: `Test a draft of the rule ${input.draft.body.name} on ${input.action.operation}`,
      fields: [],
    }),
    apply: async (tx, input) => {
      const callers = await deps.readCallers(tx.wired);

      const unnamed = pickTestRefusal(input, consent.you, callers);

      if (unnamed !== null) {
        return refuse(unnamed);
      }

      const actorID = findAskedActor(input.action.askedBy, consent.you, callers);

      invariant(actorID !== null, 'the refusal holds each caller that nothing has');

      const body = toStoredRule(input.draft.body, callers).body;

      const stored = await deps.readActiveRules(tx);

      const names = deps.readNames(tx.wired, callers);
      const issues = collectRuleIssues(body, names);

      // a draft reads as the rule that you would save
      const draft = {
        rule: input.draft.rule ?? null,
        body,
      };

      const drafted = collectDraftRules(stored, draft, tx.nowMs);

      if (drafted === null) {
        return refuse({ code: 'missing' as const });
      }

      const marked = readListed(tx.wired, input.action.operation)?.content;
      const tested = input.action.impact;
      const places = parseTestedPlaces(tested);

      invariant(places.kind === 'parsed', 'the check refused a place that does not parse');

      const effectsFor = readEffects(tx.wired);

      const action: RuledAction = {
        operation: input.action.operation,
        actorID,
        effects: tested.effects ?? effectsFor(input.action.operation),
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
        zone: await readConditionZone(deps.readZone, tx.wired),
      };

      const condition = toConditionInput(action);

      const outsidePlaces = await readOutsidePlaces(deps, tx.wired, action);
      const zone = await readWordsZone(deps.readZone, tx.wired);
      const useNames = await deps.readUseNames(tx.wired);

      const decide = (inForce: readonly StoredRule[]): RulesRuling => {
        const applicable = outsidePlaces
          ? collectScopedRules(inForce, action.effects, deps.starterRules)
          : inForce;

        const ruled = pickScopedRuling(
          consent,
          action,
          pickRuling(applicable, action, () => ({ condition })),
          outsidePlaces,
        );

        const always =
          action.actorID === consent.you
            ? null
            : pickAlwaysAsk(consent, { ...action, widensAccess: tested.widensAccess }, ruled);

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

      // A new rule has no versions yet, and the words of a rule without a condition leave the note out.
      const versions =
        draft.rule === null || body.condition === undefined
          ? []
          : await readNoteVersions(tx, drafted.draft.item, { you: consent.you, items: deps.items });

      const note = body.note;
      const isShipped = note !== undefined && deps.items.isShippedNote(note);
      const noteBy = isShipped ? 'nixie' : pickNoteWriter([...versions, { writer: 'you', body }]);

      return done({
        current: toTested(decide(stored)),
        draft: {
          ...toTested(decide(drafted.rules)),
          words: toRuleWords(body, { zone, noteBy, names: useNames, callers }),
        },
        issues: [
          ...issues,
          ...collectUnknownEffects(input.action.impact, names),
          ...(actorID === consent.you ? [OWN_ACTION_ISSUE] : []),
        ],
      });
    },
  };
}

function pickTestRefusal(input: TestInput, you: string, callers: Callers): CallerRefusal | null {
  const unknown = toStoredRule(input.draft.body, callers).unknown;
  const isAsker = findAskedActor(input.action.askedBy, you, callers) !== null;

  return pickCallerRefusal(
    { ...unknown, agents: [...unknown.agents, ...(isAsker ? [] : [input.action.askedBy])] },
    callers,
  );
}

type TestedImpact = TestInput['action']['impact'];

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

function collectUnknownEffects(impact: TestedImpact, names: InstalledNames): readonly string[] {
  return (impact.effects ?? [])
    .filter((effect) => !names.effects.has(effect))
    .map(
      (effect) =>
        `the action names the effect ${effect}, which no installed feature has, so no such action can run`,
    );
}
