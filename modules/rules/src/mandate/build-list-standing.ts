import type { Operation, OwnAction, ReadTx } from '@heynixie/kernel';
import { done } from '@heynixie/kernel';
import { z } from 'zod';
import type { RulesScope } from '../schema/rules-tables.ts';
import type { StoredRule } from '../types.ts';
import {
  MANDATE_LIST_LIMIT,
  MANDATE_READ_LIMIT,
  PROPOSE_MANDATE_OPERATION,
  listStandingOutputSchema,
  mandateInputSchema,
} from './constants.ts';
import { pickMandateEnd } from './pick-mandate-end.ts';
import { pickMandateState } from './pick-mandate-state.ts';
import { toRuleWords } from './to-rule-words.ts';

export interface ListStandingDeps {
  readonly maxHours: number;
  readonly readZone: () => string;
  readonly readActiveRules: (tx: ReadTx<RulesScope>) => Promise<readonly StoredRule[]>;
}

type ListStandingOutput = z.output<typeof listStandingOutputSchema>;

const READ_IMPACT = {
  changesData: false,
  undoable: true,
  destinations: [],
  widensAccess: false,
} as const;

// What the caller may already do without asking: its own newest mandates, and the standing allow
// and ask rules that apply to it. A mandate's rules show under the mandate while it is in force.
export function buildListStanding(
  deps: ListStandingDeps,
): Operation<RulesScope, Record<string, never>, ListStandingOutput> {
  return {
    description:
      "Lists your 50 newest mandates and the standing allow and ask rules of this conversation, each with its ID and its rules in words. A mandate also shows its proposal ID, title, expiry and state, which is pending while it waits for {{ owner.name }} on a card, then active, rejected, lapsed, ended or expired. Use it before rule.propose_mandate, to see what you may already do without asking. A rule with a condition also shows its note, the condition in words and the raw CEL. Once a mandate's proposal is forgotten, its rules in force list here with no name. Deny rules are left out.",
    toolName: 'rule_list',
    input: z.strictObject({}),
    output: listStandingOutputSchema,
    impact: () => READ_IMPACT,
    describe: () => ({ sentence: 'List your mandates and standing rules', fields: [] }),
    apply: async (tx) => {
      const zone = deps.readZone();
      const caller = tx.action.actor.id;

      const proposals = await tx.readOwnActions(PROPOSE_MANDATE_OPERATION, {
        limit: MANDATE_READ_LIMIT,
      });

      const written = await tx.db.selectFrom('rules_mandate_rules').selectAll().execute();
      const active = await deps.readActiveRules(tx);

      const inForce = new Map(active.map((rule) => [rule.item.id, rule.version]));

      const own = proposals.filter((action) => action.actorID === caller);

      const keptIDs = new Set<string>(
        own.filter((action) => parseMandateInput(action) !== null).map((action) => action.id),
      );

      const erasedIDs = new Set<string>(
        own.filter((action) => parseMandateInput(action) === null).map((action) => action.id),
      );

      const erasedVersions = new Map(
        written
          .filter((row) => erasedIDs.has(row.action_id))
          .map((row) => [row.item_id, row.version]),
      );

      const mandates = own
        .flatMap((action) => {
          const rows = written.filter((row) => row.action_id === action.id);

          return collectMandate(action, rows, {
            nowMs: tx.nowMs,
            zone,
            maxHours: deps.maxHours,
            inForce,
          });
        })
        .slice(0, MANDATE_LIST_LIMIT);

      // A rule lists under its mandate only while the whole mandate is in force and its proposal
      // still holds what it asked. Every other rule in force lists as a standing rule, and a rule
      // of a mandate whose proposal a forget erased lists with no name, since its name is the title.
      const mandateVersions = new Map(
        written
          .filter(
            (row) =>
              keptIDs.has(row.action_id) &&
              isMandateInForce(
                written.filter((other) => other.action_id === row.action_id),
                inForce,
              ),
          )
          .map((row) => [row.item_id, row.version]),
      );

      const rules = active.flatMap((rule) => {
        const body = rule.body;

        if (
          body === null ||
          body.ruling === 'deny' ||
          (body.expiresAtMs !== undefined && body.expiresAtMs <= tx.nowMs) ||
          (body.actors !== undefined && !body.actors.includes(caller)) ||
          mandateVersions.get(rule.item.id) === rule.version
        ) {
          return [];
        }

        const words = toRuleWords(body, zone);

        if (erasedVersions.get(rule.item.id) === rule.version) {
          return [{ rule: rule.shortID, ruling: body.ruling, ...words }];
        }

        return [{ rule: rule.shortID, name: body.name, ruling: body.ruling, ...words }];
      });

      return done({ mandates, rules });
    },
  };
}

// What the proposal asked for, or null once a forget erased it.
function parseMandateInput(action: OwnAction): z.output<typeof mandateInputSchema> | null {
  if (action.input.kind !== 'present') {
    return null;
  }

  const parsed = mandateInputSchema.safeParse(action.input.value);

  return parsed.success ? parsed.data : null;
}

interface MandateRuleRow {
  readonly item_id: string;
  readonly action_id: string;
  readonly version: number;
  readonly expires_at_ms: number;
}

interface MandateContext {
  readonly nowMs: number;
  readonly zone: string;
  readonly maxHours: number;
  readonly inForce: ReadonlyMap<string, number>;
}

// A forget that erased the proposal's input leaves its state, and its end once it wrote rules.
function collectMandate(
  action: OwnAction,
  rows: readonly MandateRuleRow[],
  context: MandateContext,
): ListStandingOutput['mandates'] {
  const input = parseMandateInput(action);
  const expiresAtMs = rows[0]?.expires_at_ms ?? pickProposedEnd(input, action.askedAtMs, context);

  const state = pickMandateState({
    state: action.state,
    hasAsked: action.questionShortID !== null,
    expiresAtMs,
    nowMs: context.nowMs,
    isInForce: isMandateInForce(rows, context.inForce),
  });

  if (state === null) {
    return [];
  }

  return [
    {
      mandate: action.shortID,
      proposal: action.questionShortID,
      title: input?.title ?? null,
      state,
      expiresAtMs,
      rules: input?.rules.map((rule) => toRuleWords(rule, context.zone)) ?? [],
    },
  ];
}

function pickProposedEnd(
  input: z.output<typeof mandateInputSchema> | null,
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

// Whether a mandate wrote rules and every one of them is still in force, unchanged.
function isMandateInForce(
  rows: readonly MandateRuleRow[],
  inForce: ReadonlyMap<string, number>,
): boolean {
  return rows.length > 0 && rows.every((row) => inForce.get(row.item_id) === row.version);
}
