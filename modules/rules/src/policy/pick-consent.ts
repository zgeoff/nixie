import type { PolicyInput, Ruling } from '@heynixie/kernel';
import { P, match } from 'ts-pattern';
import { z } from 'zod';
import type { RulesRuling } from '../match/pick-ruling.ts';
import { buildAlwaysAllowRule } from '../propose/build-always-allow-rule.ts';
import type { RulesPolicyConfig } from './types.ts';

export type ConsentConfig = Pick<
  RulesPolicyConfig,
  | 'you'
  | 'widensAccess'
  | 'alwaysAsk'
  | 'widenByRule'
  | 'presence'
  | 'latestWordWins'
  | 'questionLimitMs'
>;

export interface ConsentFacts {
  readonly input: PolicyInput;

  // whether the actor's presence, or the answerer's, is a fresh tap bound to this input
  readonly isTapped: boolean;
  readonly isAnswerTapped: boolean;

  // the rules' ruling on this action; null when the installed effects are not read yet
  readonly ruleRuling: (latestAfterMs: number | null) => RulesRuling | null;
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
    return buildAsk(config, input.atMs, 'it widens access, so it always asks', []);
  }

  const asking = input.effects.find((effect) => config.alwaysAsk.includes(effect));

  if (asking !== undefined) {
    return buildAsk(config, input.atMs, `it does ${asking}, which always asks`, []);
  }

  if (ruled === null) {
    return buildAsk(config, input.atMs, 'the rules have not read the installed effects yet', []);
  }

  const credits = ruled.credits.map((rule) => ({ item: rule.item, version: rule.version }));

  return match(ruled.kind)
    .with('ask', () => buildRuledAsk(config, input, ruled.text, credits))
    .with('allow', () => ({ kind: 'allow' as const, reason: { text: ruled.text, credits } }))
    .exhaustive();
}

function buildAsk(
  config: ConsentConfig,
  atMs: number,
  text: string,
  credits: Ruling['reason']['credits'],
): Ruling {
  return { kind: 'ask', reason: { text, credits }, expiresAtMs: atMs + config.questionLimitMs };
}

// When only a missing rule made it ask, the question carries the rule that would allow this action, and
// nothing wider, for the user to save. No allow rule beats an ask rule, so that question offers none.
function buildRuledAsk(
  config: ConsentConfig,
  input: PolicyInput,
  text: string,
  credits: Ruling['reason']['credits'],
): Ruling {
  const ask = buildAsk(config, input.atMs, text, credits);

  if (credits.length > 0) {
    return ask;
  }

  const always = buildAlwaysAllowRule({
    operation: input.operation,
    effects: input.effects,
    actorID: input.actor.id,
    input: input.input,
    contentArgs: input.contentArgs === null ? 'unmarked' : new Set(input.contentArgs),
    destinations: input.impact.destinations,
    uses: input.impact.uses,
    price: input.impact.price,
  });

  return always.kind === 'none'
    ? ask
    : { ...ask, reason: { ...ask.reason, detail: { always: z.json().parse(always.body) } } };
}
