import type { PolicyInput, Ruling } from '@heynixie/kernel';
import { P, match } from 'ts-pattern';
import { z } from 'zod';
import type { RulesRuling } from '../match/pick-ruling.ts';
import { buildAlwaysAllowRule } from '../propose/build-always-allow-rule.ts';
import type { RuledUse } from '../types.ts';
import type { RulesPolicyConfig } from './types.ts';

export type ConsentConfig = Pick<
  RulesPolicyConfig,
  | 'you'
  | 'widensAccess'
  | 'widenByRule'
  | 'presence'
  | 'latestWordWins'
  | 'questionLimitMs'
  | 'questionLimitByOperationMs'
>;

export interface ConsentFacts {
  readonly input: PolicyInput;

  // whether the actor's presence, or the answerer's, is a fresh tap bound to this input
  readonly isTapped: boolean;
  readonly isAnswerTapped: boolean;

  // the rules' ruling on this action; null when the installed effects are not read yet
  readonly ruleRuling: (latestAfterMs: number | null) => RulesRuling | null;

  // what an offered rule pins: the things the action uses, by short ID, and whether a feature that
  // another feature brought declares the operation
  readonly uses: readonly RuledUse[];
  readonly isBrought: boolean;
}

// What the standard consent decides before and around the rules: your own action runs, needing a
// fresh tap only when it widens access; an answer stands, and needs the answerer's fresh tap when it
// approves a widening; a matching deny refuses, and otherwise an action that widens access asks.
export function pickConsent(config: ConsentConfig, facts: ConsentFacts): Ruling {
  const input = facts.input;
  const widens = input.impact.widensAccess && config.presence === 'tap-to-widen';

  if (input.actor.id === config.you) {
    return pickTapRuling(widens && !facts.isTapped, 'you acted');
  }

  return match(input.check)
    .with({ kind: 'answer' }, (answer) => {
      const answerer = answer.answeredBy.id === config.you ? 'you' : answer.answeredBy.label;

      return pickTapRuling(widens && !facts.isAnswerTapped, `${answerer} approved it`);
    })
    .with({ kind: 'attempt', answeredAtMs: P.number }, (attempt) => {
      const deniedAfterMs = config.latestWordWins ? attempt.answeredAtMs : null;

      return pickAfterAnswer(facts, deniedAfterMs);
    })
    .otherwise(() => pickByRules(config, facts));
}

function pickTapRuling(needsTap: boolean, text: string): Ruling {
  if (!needsTap) {
    return buildAllow(text);
  }

  return {
    kind: 'deny',
    reason: {
      text: 'it widens access, so it needs a fresh passkey tap',
      credits: [],
      detail: { needs: 'presence', level: 'fresh' },
    },
  };
}

function buildAllow(text: string): Ruling {
  return { kind: 'allow', reason: { text, credits: [] } };
}

// An answer stands against every rule but a deny: with the latest word winning, only a deny changed
// after the answer stops a later attempt; otherwise any matching deny does.
function pickAfterAnswer(facts: ConsentFacts, deniedAfterMs: number | null): Ruling {
  const ruled = facts.ruleRuling(deniedAfterMs);

  if (ruled === null || ruled.kind !== 'deny') {
    return buildAllow('you approved it, and no rule written since refuses it');
  }

  const credits = ruled.credits.map((rule) => ({ item: rule.item, version: rule.version }));

  return { kind: 'deny', reason: { text: ruled.text, credits } };
}

function pickByRules(config: ConsentConfig, facts: ConsentFacts): Ruling {
  const input = facts.input;
  const ruled = facts.ruleRuling(null);

  if (ruled?.kind === 'deny') {
    const denyCredits = ruled.credits.map((rule) => ({ item: rule.item, version: rule.version }));

    return { kind: 'deny', reason: { text: ruled.text, credits: denyCredits } };
  }

  const isByRule =
    config.widensAccess === 'by-rule' ||
    config.widenByRule.some(
      (entry) => entry.actorID === input.actor.id && entry.operations.includes(input.operation),
    );

  if (input.impact.widensAccess && !isByRule && input.check.kind === 'new') {
    return buildAsk(config, input, 'it widens access, so it always asks', []);
  }

  if (ruled === null) {
    return buildAsk(config, input, 'the rules have not read the installed effects yet', []);
  }

  const credits = ruled.credits.map((rule) => ({ item: rule.item, version: rule.version }));

  return match(ruled.kind)
    .with('ask', () => buildRuledAsk(config, facts, ruled, credits))
    .with('allow', () => ({ kind: 'allow' as const, reason: { text: ruled.text, credits } }))
    .exhaustive();
}

function buildAsk(
  config: ConsentConfig,
  input: PolicyInput,
  text: string,
  credits: Ruling['reason']['credits'],
): Ruling {
  const limitMs = config.questionLimitByOperationMs?.[input.operation] ?? config.questionLimitMs;

  return { kind: 'ask', reason: { text, credits }, expiresAtMs: input.atMs + limitMs };
}

// The question carries why the rules held the action, with its effects, for each client to word.
// When only a missing rule made it ask, it also offers the rule that allows this action and nothing
// wider. No allow rule beats an ask rule, so a question an ask rule raised offers none.
function buildRuledAsk(
  config: ConsentConfig,
  facts: ConsentFacts,
  ruled: RulesRuling,
  credits: Ruling['reason']['credits'],
): Ruling {
  const input = facts.input;
  const ask = buildAsk(config, input, ruled.text, credits);
  const held = ruled.held === undefined ? {} : { held: { ...ruled.held, effects: input.effects } };
  const always = credits.length > 0 ? null : buildOffer(facts);
  const offered = always?.kind === 'rule' ? { always: always.body } : {};
  const detail = { ...held, ...offered };

  if (Object.keys(detail).length === 0) {
    return ask;
  }

  return { ...ask, reason: { ...ask.reason, detail: z.json().parse(detail) } };
}

function buildOffer(facts: ConsentFacts) {
  const input = facts.input;

  return buildAlwaysAllowRule({
    operation: input.operation,
    effects: input.effects,
    actorID: input.actor.id,
    input: input.input,
    contentArgs: input.contentArgs === null ? 'unmarked' : new Set(input.contentArgs),
    isBrought: facts.isBrought,
    destinations: input.impact.destinations,
    uses: facts.uses,
    ...(input.impact.price === undefined ? {} : { price: input.impact.price }),
  });
}
