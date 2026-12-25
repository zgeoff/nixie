import type { Operation, ReadTx, WiredReadPort, WriteTx } from '@heynixie/kernel';
import { done, invalid, refuse } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import type { z } from 'zod';
import { checkCondition } from '../condition/check-condition.ts';
import { readConditionZone } from '../policy/read-condition-zone.ts';
import { readWordsZone } from '../policy/read-words-zone.ts';
import type { RulesScope } from '../schema/rules-tables.ts';
import type { RuleBody, WrittenRule } from '../types.ts';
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
import { renderRuleWords } from './render-rule-words.ts';
import { toRuleWords } from './to-rule-words.ts';
import type { MandateInput, MandateRefusal } from './types.ts';

export interface ProposeMandateDeps {
  readonly maxHours: number;

  // your actor's ID, which tells your notes from nixie's
  readonly you: string;
  readonly readZone: WiredReadPort<[], string>;
  readonly writeRule: (tx: WriteTx<RulesScope>, body: RuleBody) => Promise<WrittenRule>;
  readonly writeOpened: Mandates['writeOpened'];
}

type ProposeMandateOutput = z.output<typeof proposeMandateOutputSchema>;

const DESCRIPTION = [
  'Proposes a mandate, a set of allow rules that end on their own at a set time, such as full authority over calendar invites today.',
  'Use it when {{ owner.name }} wants you to act without asking for a while.',
  'Check rules_list first, because a mandate may already cover the calls.',
  '{{ owner.nameAtSentenceStart }} approves it on a card before any rule takes effect, and a message then brings its ID, when it ends and each rule in words.',
].join(' ');

// A mandate goes on one card, and writes its rules only on a yes, all of them or none. Each rule
// takes the mandate's end as its own, so it stops at the end whether or not anything runs then.
export function buildProposeMandate(
  deps: ProposeMandateDeps,
): Operation<RulesScope, MandateInput, ProposeMandateOutput, MandateRefusal> {
  const pickEnd = (input: MandateInput, nowMs: number, zone: string | null) =>
    pickMandateEnd({ untilMs: input.until, nowMs, zone, maxHours: deps.maxHours });

  return {
    description: DESCRIPTION,
    toolName: 'rules_propose_mandate',
    input: mandateInputSchema.extend({
      until: mandateInputSchema.shape.until.describe(
        `When the mandate ends, at most ${String(deps.maxHours)} hours from now. Leave it out to end it at the next midnight, which is refused when that is further off than the limit.`,
      ),
    }),
    output: proposeMandateOutputSchema,
    refusal: mandateRefusalSchema,
    check: async (input, tx) => {
      if (input.title.trim() === '') {
        return invalid('title', 'Give the mandate a title with more than spaces in it.');
      }

      const faults = collectConditionFaults(input.rules);

      if (faults.length > 0) {
        return {
          kind: 'refused',
          refusal: {
            code: 'invalid_condition',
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

      const end = pickEnd(input, tx.nowMs, zone);
      const ends = end.kind === 'ends' ? formatCardTime(end.expiresAtMs, zone) : 'never';

      return {
        sentence: `Act without asking until ${ends}: ${input.title}`,
        fields: [
          { label: 'Ends', value: ends },
          ...input.rules.flatMap((rule, index) => {
            const label = `Rule ${index + 1}`;

            return [
              { label, value: renderRuleWords(rule, zone, 'plain') },
              ...(rule.condition === undefined
                ? []
                : [{ label: `${label} condition`, value: rule.condition }]),
              ...(rule.note === undefined ? [] : [{ label: `${label} note`, value: rule.note }]),
            ];
          }),
        ],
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

      const wordsZone = zone ?? 'UTC';
      const ruleIDs: string[] = [];
      const rules = [];

      for (const rule of input.rules) {
        // The title stays out of the rules, because a forget of the proposal leaves them in force.
        const body: RuleBody = { ...rule, name: 'mandate rule', expiresAtMs: end.expiresAtMs };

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
            writerID: tx.action.actor.id,
            you: deps.you,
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
