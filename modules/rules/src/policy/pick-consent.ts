import type { Listing, PolicyInput, Presence, Ruling } from '@heynixie/kernel';
import { isRecord } from '@zgeoff/std';
import { P, match } from 'ts-pattern';
import { z } from 'zod';
import { renderRuleWords } from '../mandate/render-rule-words.ts';
import type { RulesRuling } from '../match/pick-ruling.ts';
import { buildAlwaysAllowRule } from '../propose/build-always-allow-rule.ts';
import type { RuledUse } from '../types.ts';
import { isNamed } from './is-named.ts';
import { pickAlwaysAsk } from './pick-always-ask.ts';
import { pickTap } from './pick-tap.ts';
import { toContactPlace } from './to-contact-place.ts';
import type { ConsentOptions, Tap } from './types.ts';

export interface ConsentFacts {
  readonly input: PolicyInput;

  // the rules' ruling on this action
  readonly ruleRuling: (latestAfterMs: number | null) => RulesRuling;

  // what an offered rule pins: the things the action uses, by short ID, how the operation has each
  // argument pinned, every argument it takes, and whether a feature that another feature brought declares it
  readonly uses: readonly RuledUse[];
  readonly pins: Listing['pins'];
  readonly argumentNames: readonly string[];
  readonly isBrought: boolean;
}

// What the standard consent decides before and around the rules: your own action runs, with the tap
// that approving it would take; an answer stands, with the tap its action takes; a matching deny
// refuses, and otherwise an action that widens access or always asks becomes a question.
export function pickConsent(consent: ConsentOptions, facts: ConsentFacts): Ruling {
  const input = facts.input;

  if (input.actor.id === consent.you) {
    return pickOwnRuling(consent, input);
  }

  return match(input.check)
    .with({ kind: 'reach' }, () => pickReachRuling(facts))
    .with({ kind: 'answer' }, (answer) => {
      const answerer = answer.answeredBy.id === consent.you ? 'you' : answer.answeredBy.label;

      return pickTapRuling(consent, input, {
        presence: answer.presence,
        text: `${answerer} approved it`,
      });
    })
    .with({ kind: 'attempt', answeredAtMs: P.number }, (attempt) => {
      const deniedAfterMs = consent.latestWordWins ? attempt.answeredAtMs : null;

      return pickAfterAnswer(facts, deniedAfterMs);
    })
    .with({ kind: 'new' }, { kind: 'attempt', answeredAtMs: null }, () =>
      pickByRules(consent, facts),
    )
    .exhaustive();
}

// A later attempt of a send carries no evidence of its own, and the action took its tap at the start.
function pickOwnRuling(consent: ConsentOptions, input: PolicyInput): Ruling {
  const text = 'you acted';

  return match(input.check)
    .with({ kind: 'attempt' }, { kind: 'reach' }, () => buildAllow(text))
    .with({ kind: 'answer' }, (answer) =>
      pickTapRuling(consent, input, { presence: answer.presence, text }),
    )
    .with({ kind: 'new' }, () => pickTapRuling(consent, input, { presence: input.presence, text }))
    .exhaustive();
}

function buildAllow(text: string): Ruling {
  return { kind: 'allow', reason: { text, credits: [] } };
}

interface Press {
  readonly presence: Presence | null;

  // what the record says when the action goes through
  readonly text: string;
}

function pickTapRuling(consent: ConsentOptions, input: PolicyInput, press: Press): Ruling {
  const level = pickInputTap(consent, input);

  if (level === 'none' || (press.presence !== null && consent.isPresent(press.presence, level))) {
    return buildAllow(press.text);
  }

  return {
    kind: 'deny',
    canRetry: true,
    reason: { text: `it needs a ${level} passkey tap`, credits: [], detail: { level } },
  };
}

// An answer takes the tap of the action it lets run, whose impact its own input carries, and one that
// lets none run takes no tap.
function pickInputTap(consent: ConsentOptions, input: PolicyInput): Tap {
  if (input.operation === 'kernel.answer' && input.answers === undefined) {
    return 'none';
  }

  const action = input.answers ?? input;

  return pickTap(consent.tapLevels, {
    operation: action.operation,
    effects: action.effects,
    widensAccess: input.impact.widensAccess,
    alwaysAsks: isNamed(consent.alwaysAsk, action),
  });
}

// Nobody sees a question from work with no action, so its ask carries no offer, no tap and no end.
function pickReachRuling(facts: ConsentFacts): Ruling {
  const ruled = facts.ruleRuling(null);
  const credits = ruled.credits.map((rule) => ({ item: rule.item, version: rule.version }));

  return { kind: ruled.kind, reason: { text: ruled.text, credits } };
}

// An answer stands against every rule but a deny: with the latest word winning, only a deny changed
// after the answer stops a later attempt; otherwise any matching deny does. Such a deny that can't be
// checked stops it too: the send may never be taken back, and you can ask for it again.
function pickAfterAnswer(facts: ConsentFacts, deniedAfterMs: number | null): Ruling {
  const ruled = facts.ruleRuling(deniedAfterMs);
  const isUnsure = ruled.conditionErrors?.some((failed) => failed.ruling === 'deny') === true;

  if (ruled.kind === 'deny' || isUnsure) {
    return buildRuledDeny(ruled);
  }

  return buildAllow('you approved it, and no rule written since refuses it');
}

function buildRuledDeny(ruled: RulesRuling): Ruling {
  const credits = ruled.credits.map((rule) => ({ item: rule.item, version: rule.version }));

  return withDetail({ kind: 'deny', reason: { text: ruled.text, credits } }, pickErrors(ruled));
}

// Adds to what the detail holds already.
function withDetail<Held extends Ruling>(ruling: Held, detail: Readonly<Record<string, unknown>>) {
  const held = isRecord(ruling.reason.detail) ? ruling.reason.detail : {};

  return Object.keys(detail).length === 0
    ? ruling
    : { ...ruling, reason: { ...ruling.reason, detail: z.json().parse({ ...held, ...detail }) } };
}

function pickErrors(ruled: RulesRuling) {
  return ruled.conditionErrors === undefined ? {} : { conditionErrors: ruled.conditionErrors };
}

function pickByRules(consent: ConsentOptions, facts: ConsentFacts): Ruling {
  const input = facts.input;
  const ruled = facts.ruleRuling(null);

  if (ruled.kind === 'deny') {
    return buildRuledDeny(ruled);
  }

  const always = pickAlwaysAsk(consent, {
    operation: input.operation,
    effects: input.effects,
    actorID: input.actor.id,
    widensAccess: input.impact.widensAccess,
  });

  // A later attempt of an approved action is judged by the rules alone, such as at a redirect.
  if (always !== null && input.check.kind === 'new') {
    const ask = buildAsk(consent, input, always, []);

    return withDetail(ask, pickErrors(ruled));
  }

  const credits = ruled.credits.map((rule) => ({ item: rule.item, version: rule.version }));

  return match(ruled.kind)
    .with('ask', () => buildRuledAsk(consent, facts, ruled, credits))
    .with('allow', () => ({ kind: 'allow' as const, reason: { text: ruled.text, credits } }))
    .exhaustive();
}

type Asked = Extract<Ruling, { kind: 'ask' }>;

function buildAsk(
  consent: ConsentOptions,
  input: PolicyInput,
  text: string,
  credits: Ruling['reason']['credits'],
): Asked {
  const limitMs = consent.questionLimitByOperationMs?.[input.operation] ?? consent.questionLimitMs;

  return {
    kind: 'ask',
    reason: { text, credits, detail: { answerTakes: pickInputTap(consent, input) } },
    expiresAtMs: input.atMs + limitMs,
  };
}

// The question carries the hold for each client to word. When only a missing rule made it ask, it
// also offers the rule that allows this action and nothing wider, in words that name the actor by
// its label. No allow rule beats an ask rule, so a question an ask rule raised offers none.
function buildRuledAsk(
  consent: ConsentOptions,
  facts: ConsentFacts,
  ruled: RulesRuling,
  credits: Ruling['reason']['credits'],
): Ruling {
  const input = facts.input;
  const ask = buildAsk(consent, input, ruled.text, credits);
  const held = ruled.held === undefined ? {} : { held: { ...ruled.held, effects: input.effects } };

  const always =
    credits.length > 0 || isNamed(consent.neverStanding, input) ? null : buildOffer(facts);

  // an offered rule never ends, so its words hold no time for a zone to read
  const offered =
    always?.kind === 'rule'
      ? {
          always: always.body,
          alwaysWords: renderRuleWords({ ...always.body, actors: [input.actor.label] }, 'UTC'),
        }
      : {};

  return withDetail(ask, { ...held, ...offered, ...pickErrors(ruled) });
}

function buildOffer(facts: ConsentFacts) {
  const input = facts.input;

  return buildAlwaysAllowRule({
    operation: input.operation,
    effects: input.effects,
    actorID: input.actor.id,
    input: input.input,
    contentArgs: input.contentArgs === null ? 'unmarked' : new Set(input.contentArgs),
    pins: facts.pins,
    argumentNames: facts.argumentNames,
    isBrought: facts.isBrought,
    destinations: input.impact.destinations,
    contacts:
      input.impact.contacts === 'any'
        ? 'any'
        : input.impact.contacts.map((contact) => toContactPlace(contact)),
    uses: facts.uses,
    ...(input.impact.price === undefined ? {} : { price: input.impact.price }),
  });
}
