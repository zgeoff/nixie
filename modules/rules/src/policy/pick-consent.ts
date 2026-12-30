import type { PolicyInput, Presence, Ruling } from '@heynixie/kernel';
import { isRecord } from '@zgeoff/std';
import { P, match } from 'ts-pattern';
import { z } from 'zod';
import { UNKNOWN_ACTOR_PREFIX } from '../callers/constants.ts';
import { toShownRule } from '../callers/to-shown-rule.ts';
import { renderRuleWords } from '../mandate/render-rule-words.ts';
import type { RulesRuling } from '../match/pick-ruling.ts';
import { buildOffer } from '../propose/build-offer.ts';
import type { Callers, OperationArguments, RuleBody, RuledUse, UseNames } from '../types.ts';
import { isDenyUnchecked } from './is-deny-unchecked.ts';
import { isNamed } from './is-named.ts';
import { pickAlwaysAsk } from './pick-always-ask.ts';
import { pickTap } from './pick-tap.ts';
import { pickUnaskedRuling } from './pick-unasked-ruling.ts';
import type { ConsentOptions, Tap } from './types.ts';

export interface ConsentFacts {
  readonly input: PolicyInput;
  readonly outsidePlaces?: boolean;
  readonly isOfferApplicable?: (body: RuleBody) => boolean;

  // the rules' ruling on this action
  readonly ruleRuling: (latestAfterSeq: number | null) => RulesRuling;

  // Look up the installed operation only when we offer a rule for it.
  readonly uses: readonly RuledUse[];
  readonly resolveArguments: () => OperationArguments | null;

  // what the words of an offered rule call those things
  readonly names: UseNames;

  // who the offered rule can name
  readonly callers: Callers;
}

// The standard consent around the rules: your own action runs, with the tap that approving it would take.
// An answer stands, with its action's tap, against every rule but a deny changed since. An action that
// widens access or always asks becomes a question, unless a deny refuses it or a rule lifts it.
export function pickConsent(consent: ConsentOptions, facts: ConsentFacts): Ruling {
  const input = facts.input;

  if (input.actor.id === consent.you) {
    return pickOwnRuling(consent, input);
  }

  return match(input.check)
    .with({ kind: 'reach' }, () => pickReachRuling(facts))
    .with({ kind: 'answer' }, (answer) => {
      const answerer = answer.answeredBy.id === consent.you ? 'you' : answer.answeredBy.label;
      const standing = pickAfterAnswer(facts, answer.answeredSeq);

      return standing.kind === 'deny'
        ? standing
        : pickTapRuling(consent, input, {
            presence: answer.presence,
            isRecent: consent.recentWithoutTap?.includes(answer.answeredBy.id) ?? false,
            text: `${answerer} approved it`,
          });
    })
    .with({ kind: 'attempt', answeredSeq: P.number }, (attempt) => {
      const deniedAfterSeq = consent.latestWordWins ? attempt.answeredSeq : null;

      return pickAfterAnswer(facts, deniedAfterSeq);
    })
    .with({ kind: 'new' }, { kind: 'attempt', answeredSeq: null }, () =>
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

  // whether the press itself counts as a recent tap
  readonly isRecent?: boolean;

  // what the record says when the action goes through
  readonly text: string;
}

function pickTapRuling(consent: ConsentOptions, input: PolicyInput, press: Press): Ruling {
  const level = pickInputTap(consent, input);

  if (
    level === 'none' ||
    (level === 'recent' && press.isRecent === true) ||
    (press.presence !== null && consent.isPresent(press.presence, level))
  ) {
    return buildAllow(press.text);
  }

  return {
    kind: 'deny',
    canRetry: true,
    reason: {
      text: `it needs a ${level === 'recent' ? 'recent' : 'fresh'} passkey tap`,
      credits: [],
      detail: { level },
    },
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

  return { kind: ruled.kind, reason: { text: pickRuleText(facts, ruled), credits } };
}

const OUTSIDE_PLACES = "it reaches outside the agent's places";

function pickRuleText(facts: ConsentFacts, ruled: RulesRuling): string {
  return facts.outsidePlaces === true && ruled.kind === 'ask' && ruled.credits.length === 0
    ? OUTSIDE_PLACES
    : ruled.text;
}

// An answer stands against every rule but a deny that changed after the given place in the log, or any
// deny for null. Such a deny that can't be checked stops the action too, because it may never be taken
// back, and you can ask for it again.
function pickAfterAnswer(facts: ConsentFacts, deniedAfterSeq: number | null): Ruling {
  const ruled = facts.ruleRuling(deniedAfterSeq);

  if (ruled.kind === 'deny' || isDenyUnchecked(ruled)) {
    return buildRuledDeny(ruled);
  }

  return buildAllow('you approved it, and no rule written since refuses it');
}

function buildRuledDeny(ruled: RulesRuling): Ruling {
  const credits = ruled.credits.map((rule) => ({ item: rule.item, version: rule.version }));

  return withDetail(
    { kind: 'deny', reason: { text: ruled.text, credits } },
    {
      ...(ruled.deniedBy === undefined ? {} : { deniedBy: ruled.deniedBy }),
      ...pickErrors(ruled),
    },
  );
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
  const standing = facts.ruleRuling(null);
  const unasked = pickUnaskedRuling(consent, input, standing);
  const ruled = facts.outsidePlaces === true && unasked.kind === 'allow' ? standing : unasked;

  if (ruled.kind === 'deny') {
    return buildRuledDeny(ruled);
  }

  const always = pickAlwaysAsk(
    consent,
    {
      operation: input.operation,
      effects: input.effects,
      actorID: input.actor.id,
      widensAccess: input.impact.widensAccess,
    },
    ruled,
  );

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
// also offers the rule that allows this action and nothing wider, for an actor that a rule can name.
// No allow rule beats an ask rule, so a question an ask rule raised offers none.
function buildRuledAsk(
  consent: ConsentOptions,
  facts: ConsentFacts,
  ruled: RulesRuling,
  credits: Ruling['reason']['credits'],
): Ruling {
  const input = facts.input;
  const ask = buildAsk(consent, input, pickRuleText(facts, ruled), credits);
  const held = ruled.held === undefined ? {} : { held: { ...ruled.held, effects: input.effects } };

  const always =
    credits.length > 0 || isNamed(consent.neverStanding, input)
      ? null
      : buildOffer(input, facts.uses, {
          ...(facts.resolveArguments() ?? { pins: {}, argumentNames: [], isNamedAlone: false }),
          contentArgs: input.contentArgs,
        });

  const offered =
    always?.kind === 'rule' && facts.isOfferApplicable?.(always.body) !== false
      ? buildShownOffer(always.body, facts)
      : {};

  return withDetail(ask, { ...held, ...offered, ...pickErrors(ruled) });
}

// The offer as you would write it, or none for an actor that no rule can name. An offered rule never
// ends, so its words hold no time for a zone to read.
function buildShownOffer(body: RuleBody, facts: ConsentFacts) {
  const shown = toShownRule(body, facts.callers);

  if (shown.system?.some((name) => name.startsWith(UNKNOWN_ACTOR_PREFIX)) === true) {
    return {};
  }

  const words = renderRuleWords(body, {
    zone: 'UTC',
    wording: 'marked',
    names: facts.names,
    callers: facts.callers,
  });

  return { always: shown, alwaysWords: renderOfferWords(words, body) };
}

// A rule that names the operation alone holds it to nothing, so the card says how far it reaches.
function renderOfferWords(words: string, body: RuleBody): string {
  const isAlone = body.checks === undefined && body.impact === undefined && body.uses === undefined;

  return isAlone ? `${words} This covers any use of it, whatever it is given.` : words;
}
