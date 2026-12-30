import type { DescriptionField, Operation, ReadTx, WiredReadPort, WriteTx } from '@heynixie/kernel';
import { done, invalid, refuse } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import type { z } from 'zod';
import { pickCallerRefusal } from '../callers/pick-caller-refusal.ts';
import type { CallerRefusal } from '../callers/pick-caller-refusal.ts';
import { toStoredRule } from '../callers/to-stored-rule.ts';
import { checkCondition } from '../condition/check-condition.ts';
import { readConditionZone } from '../policy/read-condition-zone.ts';
import { readWordsZone } from '../policy/read-words-zone.ts';
import type { RulesScope } from '../schema/rules-tables.ts';
import type { Callers, RuleBody, UseNames, WrittenRule } from '../types.ts';
import { collectConditionFields } from './collect-condition-fields.ts';
import {
  MANDATE_READ_LIMIT,
  MANDATE_RULE_WRITTEN_KIND,
  PROPOSE_MANDATE_OPERATION,
  mandateInputSchema,
  mandateRefusalSchema,
  proposeMandateOutputSchema,
} from './constants.ts';
import type { Mandates } from './create-mandates.ts';
import { formatCardTime } from './format-card-time.ts';
import { pickMandateEnd } from './pick-mandate-end.ts';
import type { MandateEnd } from './pick-mandate-end.ts';
import { renderQuoted } from './render-quoted.ts';
import { renderRuleWords } from './render-rule-words.ts';
import { toRuleWords } from './to-rule-words.ts';
import type { MandateInput, MandateRefusal } from './types.ts';

export interface ProposeMandateDeps {
  // your actor's ID, which tells your notes from nixie's
  readonly you: string;
  readonly readZone: WiredReadPort<[], string>;
  readonly readUseNames: WiredReadPort<[], UseNames>;
  readonly readCallers: WiredReadPort<[], Callers>;
  readonly writeRule: (tx: WriteTx<RulesScope>, body: RuleBody) => Promise<WrittenRule>;
  readonly writeOpened: Mandates['writeOpened'];
}

type ProposeMandateOutput = z.output<typeof proposeMandateOutputSchema>;

const DESCRIPTION = [
  'Proposes a mandate, a set of allow rules that end on their own at a set time, such as full authority over calendar invites today.',
  'Use it when {{ owner.name }} wants you to act without asking for a while.',
  'Check rules_list first, because a mandate may already cover the calls.',
  'Unless a rule lets you start one without asking, {{ owner.name }} approves it on a card before any rule takes effect, and a message then brings its ID, when it ends and each rule in words.',
].join(' ');

// A mandate goes on one card, and writes its rules only on a yes, all of them or none. Each rule
// takes the mandate's end as its own, so it stops at the end whether or not anything runs then.
export function buildProposeMandate(
  deps: ProposeMandateDeps,
): Operation<RulesScope, MandateInput, ProposeMandateOutput, MandateRefusal> {
  return {
    description: DESCRIPTION,
    toolName: 'rules_propose_mandate',
    input: mandateInputSchema.extend({
      until: mandateInputSchema.shape.until.describe(
        'When the mandate ends, however far off. Leave it out to end it at the next midnight.',
      ),
    }),
    output: proposeMandateOutputSchema,

    // Finding the deadline opens recent proposals, but the result names only the new rules and mandate.
    sources: (_output, touched) =>
      touched.filter(
        (subject) => subject.type === 'rules.rule' || subject.type === 'rules.mandate',
      ),
    refusal: mandateRefusalSchema,
    describeRefusal: (refusal) => refusal.message,
    check: async (input, tx) => {
      if (input.title.trim() === '') {
        return invalid('title', 'Give the mandate a title with more than spaces in it.');
      }

      const callers = await deps.readCallers(tx.wired);

      const unnamed = pickMandateRefusal(input, callers);

      if (unnamed !== null) {
        return { kind: 'refused', refusal: unnamed };
      }

      const faults = collectConditionFaults(input.rules);

      if (faults.length > 0) {
        return {
          kind: 'refused',
          refusal: {
            code: 'invalid_condition',
            faults: [...faults],
            message: `nixie can't use this mandate: ${faults.join('; ')}. Fix each fault and propose it again. Give each rule with a condition a note that says what it means.`,
          },
        };
      }

      const zone = await readConditionZone(deps.readZone, tx.wired);

      const end = pickEnd(input, tx.nowMs, zone);

      return end.kind === 'refused' ? { kind: 'refused', refusal: end.refusal } : undefined;
    },
    impact: () => ({ changesData: true, undoable: false, destinations: [], widensAccess: true }),
    describe: async (input, tx) => {
      const zone = await readWordsZone(deps.readZone, tx.wired);
      const names = await deps.readUseNames(tx.wired);

      const end = pickEnd(input, tx.nowMs, zone);

      const callers = await deps.readCallers(tx.wired);

      const ends = end.kind === 'ends' ? formatCardTime(end.expiresAtMs, zone) : 'never';

      const worded = input.rules.map((rule) => ({
        rule,
        words: renderRuleWords(toStoredBody(rule, callers), {
          zone,
          wording: 'plain',
          names,
          callers,
        }),
      }));

      // The title is the proposer's words, so the rules open the card and the title keeps to its field.
      return {
        sentence: worded.map((one) => one.words).join(' '),
        fields: [
          { label: 'Title', value: renderQuoted(input.title) },
          { label: 'Ends', value: ends },
          ...worded.flatMap((one, index) => {
            const label = `Rule ${index + 1}`;
            const words: DescriptionField = { label, value: one.words };

            // A mandate of yours takes no card, so the notes on a card are nixie's.
            return [[words], collectConditionFields(one.rule, { label, noteBy: 'nixie' })].flat();
          }),
        ],
        approveLabel: 'Start the mandate',
      };
    },
    expiresAtMs: async (input, tx) => {
      const zone = await readConditionZone(deps.readZone, tx.wired);

      const end = pickEnd(input, tx.nowMs, zone);

      return end.kind === 'ends' ? end.expiresAtMs : tx.nowMs;
    },
    apply: async (tx, input) => {
      const zone = await readConditionZone(deps.readZone, tx.wired);
      const shownAtMs = await readShownEnd(tx, tx.action.id);

      // The yes is to the end on the card, whatever your zone is by now. The card closes at that end,
      // so a yes never lands past it.
      const end: MandateEnd =
        shownAtMs === null
          ? pickEnd(input, tx.action.askedAtMs, zone)
          : { kind: 'ends', expiresAtMs: shownAtMs };

      if (end.kind === 'refused') {
        return refuse(end.refusal);
      }

      const names = await deps.readUseNames(tx.wired);
      const callers = await deps.readCallers(tx.wired);

      const unnamed = pickMandateRefusal(input, callers);

      if (unnamed !== null) {
        return refuse(unnamed);
      }

      const wordsZone = zone ?? 'UTC';
      const ruleIDs: string[] = [];
      const rules = [];

      for (const rule of input.rules) {
        // The title stays out of the rules, because a forget of the proposal leaves them in force.
        const body: RuleBody = {
          ...toStoredBody(rule, callers),
          expiresAtMs: end.expiresAtMs,
        };

        const written = await deps.writeRule(tx, body);

        await tx.append({
          kind: MANDATE_RULE_WRITTEN_KIND,
          subject: { type: 'rules.rule', id: written.item.id },
          clear: {
            actionID: tx.action.id,
            version: written.version,
            expiresAtMs: end.expiresAtMs,
          },
        });

        ruleIDs.push(written.item.id);

        rules.push({
          rule: written.shortID,
          ...toRuleWords(body, {
            zone: wordsZone,
            names,
            noteBy: tx.action.actor.id === deps.you ? 'you' : 'nixie',
            callers,
          }),
        });
      }

      const mandate = await deps.writeOpened(tx, {
        actionID: tx.action.id,
        ruleIDs,
        title: input.title,
        expiresAtMs: end.expiresAtMs,
      });

      return done({ mandate, expiresAtMs: end.expiresAtMs, rules });
    },
  };
}

// Every name in the mandate's rules that no caller has, in one refusal.
function pickMandateRefusal(input: MandateInput, callers: Callers): CallerRefusal | null {
  const unknown = input.rules.map(
    (rule) => toStoredRule({ ...rule, name: 'mandate rule' }, callers).unknown,
  );

  return pickCallerRefusal(
    {
      agents: [...new Set(unknown.flatMap((one) => one.agents))],
      system: [...new Set(unknown.flatMap((one) => one.system))],
    },
    callers,
  );
}

// One fault for each rule whose condition fails the check, named by the rule's place, from 1.
function collectConditionFaults(rules: MandateInput['rules']): readonly string[] {
  return rules.flatMap((rule, index) => {
    if (rule.condition === undefined) {
      return [];
    }

    const checked = checkCondition({ cel: rule.condition, note: rule.note });

    return checked.ok ? [] : [`rules.${index + 1}.condition: ${checked.fault}: ${checked.detail}`];
  });
}

function pickEnd(input: MandateInput, nowMs: number, zone: string | null): MandateEnd {
  return pickMandateEnd({ untilMs: input.until, nowMs, zone });
}

// A mandate's rule as it is saved, under the name each one takes.
function toStoredBody(rule: MandateInput['rules'][number], callers: Callers): RuleBody {
  return toStoredRule({ ...rule, name: 'mandate rule' }, callers).body;
}

// The end that the card showed, or null for a mandate that took no card.
async function readShownEnd(tx: ReadTx<RulesScope>, actionID: string): Promise<number | null> {
  const proposals = await tx.readOwnActions(PROPOSE_MANDATE_OPERATION, {
    limit: MANDATE_READ_LIMIT,
  });

  const proposal = proposals.find((action) => action.id === actionID);

  // A guess at the end could let the rules outlast the card, so an approval that can't read it fails.
  invariant(proposal !== undefined, 'the proposal is among the newest');

  return proposal.deadlineMs;
}
