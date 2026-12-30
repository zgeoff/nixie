import type { Operation, OwnAction, ReadTx, WiredReadPort } from '@heynixie/kernel';
import { done } from '@heynixie/kernel';
import { z } from 'zod';
import { toShownRule } from '../callers/to-shown-rule.ts';
import { toStoredRule } from '../callers/to-stored-rule.ts';
import { READ_IMPACT } from '../constants.ts';
import { isCallerMatch } from '../match/is-caller-match.ts';
import { readWordsZone } from '../policy/read-words-zone.ts';
import type { RulesScope, RulesTables } from '../schema/rules-tables.ts';
import type { NoteWriterDeps } from '../tables/read-note-versions.ts';
import { readNoteWriters } from '../tables/read-note-writers.ts';
import type { Callers, StoredRule, UseNames } from '../types.ts';
import {
  MANDATE_LIST_LIMIT,
  MANDATE_READ_LIMIT,
  PROPOSE_MANDATE_OPERATION,
  listStandingOutputSchema,
} from './constants.ts';
import { parseMandateInput } from './parse-mandate-input.ts';
import { parseRuleIDs } from './parse-rule-ids.ts';
import { pickMandateState } from './pick-mandate-state.ts';
import { toRuleWords } from './to-rule-words.ts';

export interface ListStandingDeps extends NoteWriterDeps {
  readonly readZone: WiredReadPort<[], string>;
  readonly readUseNames: WiredReadPort<[], UseNames>;
  readonly readCallers: WiredReadPort<[], Callers>;
  readonly readActiveRules: (tx: ReadTx<RulesScope>) => Promise<readonly StoredRule[]>;
}

type ListStandingOutput = z.output<typeof listStandingOutputSchema>;

const inputSchema = z.strictObject({});

// What the caller may already do without asking: the newest mandates, whoever started them, and the
// standing allow and ask rules that apply to it. A mandate's rules show under the mandate while it is
// in force.
export function buildListStanding(
  deps: ListStandingDeps,
): Operation<RulesScope, Record<string, never>, ListStandingOutput> {
  return {
    description:
      'Lists what you may do in this conversation without asking, and what you must ask for: the standing allow and ask rules, and the 50 newest mandates, whoever started them, each with its rules in words. Use it before rules_propose_mandate, because a mandate may already cover the calls. A mandate also shows its title, when it ends and its state: pending while it waits for {{ owner.name }}, then active, rejected, lapsed, ended or expired. It gets its ID once it is approved. A rule with a condition shows the condition in words and as written, and noteBy says who wrote its note: you for {{ owner.name }}, nixie for any other. A standing rule also gives its version and its body, which an edit with rules_change starts from. Rules that deny are left out.',
    toolName: 'rules_list',
    input: inputSchema,
    output: listStandingOutputSchema,
    impact: () => READ_IMPACT,
    describe: () => ({ sentence: 'List the mandates and standing rules', fields: [] }),
    apply: async (tx) => {
      const zone = await readWordsZone(deps.readZone, tx.wired);
      const names = await deps.readUseNames(tx.wired);
      const callers = await deps.readCallers(tx.wired);

      // A rule for the runs of a task names a cause that no call from here has.
      const caller = { actorID: tx.action.actor.id, cause: tx.action.cause };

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

      const proposed = proposals.map((action) => ({
        action,
        input: parseMandateInput(action.input),
        opened: opened.find((row) => row.action_id === action.id) ?? null,
      }));

      const mandates = proposed
        .flatMap((proposal) =>
          collectMandate(proposal, {
            nowMs: tx.nowMs,
            zone,
            names,
            callers,
            you: deps.you,
            heldIDs,
          }),
        )
        .slice(0, MANDATE_LIST_LIMIT);

      // A rule lists under its mandate while the mandate holds it and its proposal still says what it
      // asked. Every other rule in force lists as a standing rule.
      const listedIDs = new Set(
        proposed.flatMap((proposal) =>
          proposal.input === null || proposal.opened === null || proposal.opened.ended === 'early'
            ? []
            : parseRuleIDs(proposal.opened.rule_ids).filter((ruleID) => heldIDs.has(ruleID)),
        ),
      );

      const standing = active.flatMap((rule) => {
        const body = rule.body;

        if (
          body === null ||
          body.ruling === 'deny' ||
          (body.expiresAtMs !== undefined && body.expiresAtMs <= tx.nowMs) ||
          !isCallerMatch(body, caller) ||
          listedIDs.has(rule.item.id)
        ) {
          return [];
        }

        return [
          {
            item: rule.item,
            shortID: rule.shortID,
            version: rule.version,
            ruling: body.ruling,
            body,
          },
        ];
      });

      const noteWriters = await readNoteWriters(tx, standing, deps);

      const rules = standing.flatMap((rule) => [
        {
          rule: rule.shortID,
          name: rule.body.name,
          ruling: rule.ruling,
          version: rule.version,
          body: toShownRule(rule.body, callers),
          ...toRuleWords(rule.body, {
            zone,
            names,
            callers,
            noteBy: noteWriters.get(rule.item.id),
          }),
        },
      ]);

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
  readonly names: UseNames;
  readonly callers: Callers;
  readonly you: string;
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
  const expiresAtMs = opened?.expires_at_ms ?? action.deadlineMs;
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
      rules: rules.map((rule) =>
        toRuleWords(toStoredRule({ ...rule, name: 'mandate rule' }, context.callers).body, {
          zone: context.zone,
          names: context.names,
          callers: context.callers,
          noteBy: action.actorID === context.you ? 'you' : 'nixie',
        }),
      ),
    },
  ];
}
