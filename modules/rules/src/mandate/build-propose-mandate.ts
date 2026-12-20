import type { Operation, SubjectRef, WriteTx } from '@heynixie/kernel';
import { done, invalid, refuse } from '@heynixie/kernel';
import type { z } from 'zod';
import { checkCondition } from '../condition/check-condition.ts';
import type { RulesScope } from '../schema/rules-tables.ts';
import type { RuleBody } from '../types.ts';
import {
  MANDATE_RULE_WRITTEN_KIND,
  mandateInputSchema,
  mandateRefusalSchema,
  proposeMandateOutputSchema,
} from './constants.ts';
import { formatZonedISO } from './format-zoned-iso.ts';
import { pickMandateEnd } from './pick-mandate-end.ts';
import { renderRuleWords } from './render-rule-words.ts';
import { toRuleWords } from './to-rule-words.ts';
import type { MandateInput, MandateRefusal } from './types.ts';

export interface WrittenRule {
  readonly item: SubjectRef;
  readonly shortID: string;
  readonly version: number;
}

// What a rule write gives: the rule, or the refusal the rules' own checks gave.
export type RuleWrite =
  | { readonly kind: 'written'; readonly rule: WrittenRule }
  | { readonly kind: 'refused'; readonly message: string };

export interface ProposeMandateDeps {
  readonly maxHours: number;
  readonly readZone: () => string;
  readonly writeRule: (tx: WriteTx<RulesScope>, body: RuleBody) => Promise<RuleWrite>;
}

type ProposeMandateOutput = z.output<typeof proposeMandateOutputSchema>;

// A mandate goes on one card, and writes its rules only on a yes, all of them or none. Each rule
// takes the title as its name and the mandate's end as its own, so it stops at the end whether or
// not anything runs then.
export function buildProposeMandate(
  deps: ProposeMandateDeps,
): Operation<RulesScope, MandateInput, ProposeMandateOutput, MandateRefusal> {
  const readEnd = (input: MandateInput, nowMs: number) =>
    pickMandateEnd({
      expires: input.expires,
      nowMs,
      zone: deps.readZone(),
      maxHours: deps.maxHours,
    });

  return {
    description: buildMandateDescription(deps.maxHours),
    toolName: 'rule_propose_mandate',
    input: mandateInputSchema,
    output: proposeMandateOutputSchema,
    refusal: mandateRefusalSchema,
    check: (input, tx) => {
      if (input.title.trim() === '') {
        return invalid('title', 'Give the mandate a title with more than spaces in it.');
      }

      const faults = collectConditionFaults(input.rules);

      if (faults.length > 0) {
        return {
          kind: 'refused',
          refusal: {
            code: 'invalid_condition',
            message: `The mandate was refused: ${faults.join('; ')}. Fix each fault and propose again. A condition stays inside the subset, and a note says what it means.`,
          },
        };
      }

      const end = readEnd(input, tx.nowMs);

      return end.kind === 'refused' ? { kind: 'refused', refusal: end.refusal } : undefined;
    },
    impact: () => ({ changesData: true, undoable: false, destinations: [], widensAccess: true }),
    describe: (input, tx) => {
      const zone = deps.readZone();
      const end = readEnd(input, tx.nowMs);
      const ends = end.kind === 'ends' ? formatZonedISO(end.expiresAtMs, zone) : 'never';

      return {
        sentence: `Act without asking until ${ends}: ${input.title}`,
        fields: [
          { label: 'Ends', value: ends },
          ...input.rules.map((rule, index) => ({
            label: `Rule ${index + 1}`,
            value:
              rule.condition === undefined
                ? renderRuleWords(rule, zone)
                : `${renderRuleWords(rule, zone)} The condition: ${rule.condition}. Its note: ${rule.note ?? ''}`,
          })),
        ],
      };
    },
    expiresAtMs: (input, tx) => {
      const end = readEnd(input, tx.nowMs);

      return end.kind === 'ends' ? end.expiresAtMs : tx.nowMs;
    },
    apply: async (tx, input) => {
      const zone = deps.readZone();
      const end = readEnd(input, tx.action.askedAtMs);

      // The card closes at the end, so a yes never lands past it.
      if (end.kind === 'refused') {
        return refuse(end.refusal);
      }

      const rules = [];

      for (const rule of input.rules) {
        const body: RuleBody = { ...rule, name: input.title, expiresAtMs: end.expiresAtMs };

        const write = await deps.writeRule(tx, body);

        // The refusal rolls back the rules already written, so a yes writes all of them or none.
        if (write.kind === 'refused') {
          return refuse({ code: 'rule_refused', message: write.message });
        }

        const written = write.rule;

        await tx.append({
          kind: MANDATE_RULE_WRITTEN_KIND,
          subject: { type: 'rules.rule', id: written.item.id },
          clear: {
            actionID: tx.action.id,
            version: written.version,
            expiresAtMs: end.expiresAtMs,
          },
        });

        rules.push({ rule: written.shortID, ...toRuleWords(body, zone) });
      }

      return done({ expiresAtMs: end.expiresAtMs, rules });
    },
  };
}

// v1's text, without what v2 has no tool or rule field for.
export function buildMandateDescription(maxHours: number): string {
  return (
    'Proposes a mandate, a set of allow rules that end on their own at a set time, such as ' +
    'full authority over calendar invites today, and returns its ID, its expiry and each ' +
    'rule in words. Use it when {{ owner.name }} wants you to act without asking for a ' +
    'while. Check rule.list first, because a mandate may already cover the calls. ' +
    '{{ owner.nameAtSentenceStart }} approves it on a card before any rule takes effect. ' +
    `A mandate lasts at most ${String(maxHours)} hours, and ends at the next midnight when ` +
    'expires is left out. When that midnight is further off than the limit, give expires.'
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
