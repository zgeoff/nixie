import type { Operation, OwnAction, ReadTx, WiredReadPort } from '@heynixie/kernel';
import { done } from '@heynixie/kernel';
import { z } from 'zod';
import { READ_IMPACT } from '../constants.ts';
import { readWordsZone } from '../policy/read-words-zone.ts';
import type { RulesScope, RulesTables } from '../schema/rules-tables.ts';
import type { StoredRule } from '../types.ts';
import {
  MANDATE_LIST_LIMIT,
  MANDATE_READ_LIMIT,
  PROPOSE_MANDATE_OPERATION,
  listStandingOutputSchema,
} from './constants.ts';
import { parseMandateInput } from './parse-mandate-input.ts';
import { parseRuleIDs } from './parse-rule-ids.ts';
import { pickMandateEnd } from './pick-mandate-end.ts';
import { pickMandateState } from './pick-mandate-state.ts';
import { toRuleWords } from './to-rule-words.ts';

export interface ListStandingDeps {
  readonly maxHours: number;
  readonly readZone: WiredReadPort<[], string>;
  readonly readActiveRules: (tx: ReadTx<RulesScope>) => Promise<readonly StoredRule[]>;
}

type ListStandingOutput = z.output<typeof listStandingOutputSchema>;

// What the caller may already do without asking: its own newest mandates, and the standing allow
// and ask rules that apply to it. A mandate's rules show under the mandate while it is in force.
export function buildListStanding(
  deps: ListStandingDeps,
): Operation<RulesScope, Record<string, never>, ListStandingOutput> {
  return {
    description:
      'Lists your 50 newest mandates and the standing allow and ask rules of this conversation, each with its ID and its rules in words. A mandate has no ID until it is approved. It also shows its proposal ID, title, expiry and state, which is pending while it waits for {{ owner.name }} on a card, then active, rejected, lapsed, ended or expired. Use it before rule.propose_mandate, to see what you may already do without asking. A rule with a condition also shows its note, the condition in words and the raw CEL. Deny rules are left out.',
    toolName: 'rule_list',
    input: z.strictObject({}),
    output: listStandingOutputSchema,
    impact: () => READ_IMPACT,
    describe: () => ({ sentence: 'List your mandates and standing rules', fields: [] }),
    apply: async (tx) => {
      const zone = await readWordsZone(deps.readZone, tx.wired);

      const caller = tx.action.actor.id;

      const proposals = await tx.readOwnActions(PROPOSE_MANDATE_OPERATION, {
        limit: MANDATE_READ_LIMIT,
      });

      const opened = await tx.db.selectFrom('rules_mandates').selectAll().execute();

      const written = await tx.db
        .selectFrom('rules_mandate_rules')
        .select(['item_id', 'version'])
        .execute();

      const active = await deps.readActiveRules(tx);

      const versions = new Map(written.map((row) => [row.item_id, row.version]));

      // the rules in force that are still as a mandate wrote them
      const heldIDs = new Set(
        active
          .filter((rule) => versions.get(rule.item.id) === rule.version)
          .map((rule) => rule.item.id),
      );

      const own = proposals
        .filter((action) => action.actorID === caller)
        .map((action) => ({
          action,
          input: parseMandateInput(action.input),
          opened: opened.find((row) => row.action_id === action.id) ?? null,
        }));

      const mandates = own
        .flatMap((proposal) =>
          collectMandate(proposal, { nowMs: tx.nowMs, zone, maxHours: deps.maxHours, heldIDs }),
        )
        .slice(0, MANDATE_LIST_LIMIT);

      // A rule lists under its mandate while the mandate holds it and its proposal still says what it
      // asked. Every other rule in force lists as a standing rule, and one of a mandate whose proposal
      // a forget erased lists with no name, since its name is the title.
      const listedIDs = new Set(
        own.flatMap((proposal) =>
          proposal.input === null || proposal.opened === null || proposal.opened.ended === 'early'
            ? []
            : parseRuleIDs(proposal.opened.rule_ids).filter((ruleID) => heldIDs.has(ruleID)),
        ),
      );

      const unnamedIDs = new Set(
        own.flatMap((proposal) =>
          proposal.input === null && proposal.opened !== null
            ? parseRuleIDs(proposal.opened.rule_ids).filter((ruleID) => heldIDs.has(ruleID))
            : [],
        ),
      );

      const rules = active.flatMap((rule) => {
        const body = rule.body;

        if (
          body === null ||
          body.ruling === 'deny' ||
          (body.expiresAtMs !== undefined && body.expiresAtMs <= tx.nowMs) ||
          (body.actors !== undefined && !body.actors.includes(caller)) ||
          listedIDs.has(rule.item.id)
        ) {
          return [];
        }

        const words = toRuleWords(body, zone);

        return unnamedIDs.has(rule.item.id)
          ? [{ rule: rule.shortID, ruling: body.ruling, ...words }]
          : [{ rule: rule.shortID, name: body.name, ruling: body.ruling, ...words }];
      });

      return done({ mandates, rules });
    },
  };
}

interface Proposal {
  readonly action: OwnAction;
  readonly input: ReturnType<typeof parseMandateInput>;

  // null until you approve it
  readonly opened: RulesTables['rules_mandates'] | null;
}

interface MandateContext {
  readonly nowMs: number;
  readonly zone: string;
  readonly maxHours: number;
  readonly heldIDs: ReadonlySet<string>;
}

// A forget that erased the proposal's input leaves its state, and its end once it wrote rules. While a
// mandate is active it lists only the rules it still holds.
function collectMandate(
  proposal: Proposal,
  context: MandateContext,
): ListStandingOutput['mandates'] {
  const action = proposal.action;
  const input = proposal.input;
  const opened = proposal.opened;
  const expiresAtMs = opened?.expires_at_ms ?? pickProposedEnd(input, action.askedAtMs, context);
  const ruleIDs = opened === null ? [] : parseRuleIDs(opened.rule_ids);
  const holdsRule = ruleIDs.some((ruleID) => context.heldIDs.has(ruleID));

  const state = pickMandateState({
    state: action.state,
    hasAsked: action.questionShortID !== null,
    expiresAtMs,
    nowMs: context.nowMs,
    isInForce: opened?.ended === 'expired' || (opened?.ended === null && holdsRule),
  });

  if (state === null) {
    return [];
  }

  const rules = (input?.rules ?? []).filter((_rule, index) => {
    const ruleID = ruleIDs[index];

    return state !== 'active' || (ruleID !== undefined && context.heldIDs.has(ruleID));
  });

  return [
    {
      mandate: opened?.short_id ?? null,
      proposal: action.questionShortID,
      title: input?.title ?? null,
      state,
      expiresAtMs,
      rules: rules.map((rule) => toRuleWords(rule, context.zone)),
    },
  ];
}

function pickProposedEnd(
  input: ReturnType<typeof parseMandateInput>,
  askedAtMs: number,
  context: MandateContext,
): number | null {
  if (input === null) {
    return null;
  }

  const end = pickMandateEnd({
    expires: input.expires,
    nowMs: askedAtMs,
    zone: context.zone,
    maxHours: context.maxHours,
  });

  return end.kind === 'ends' ? end.expiresAtMs : null;
}
