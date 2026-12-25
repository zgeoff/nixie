import { findOverLimit } from '../../limits/find-over-limit.ts';
import { refuseUnknownTools } from '../../operations/refuse-unknown-tools.ts';
import { pickActionNames } from '../choice/pick-action-names.ts';
import { pickStandingUses } from '../choice/pick-standing-uses.ts';
import { pickTaskAccounts } from '../choice/pick-task-accounts.ts';
import { pickTaskChoice } from '../choice/pick-task-choice.ts';
import { pickToolUses } from '../choice/pick-tool-uses.ts';
import type { TaskDefinition } from '../state/stored-definition.ts';
import { LIMITS_DAMAGED } from './setting-refusal.ts';
import type { SettingRefusal } from './setting-refusal.ts';
import type { AskedSettings, SettingFacts } from './types.ts';

export type NextDefinition =
  | { readonly kind: 'next'; readonly definition: TaskDefinition }
  | { readonly kind: 'refused'; readonly refusal: SettingRefusal };

// What a task is given once a call has its way, or why it can't. Each name is looked up once, here, and
// the task keeps what the name stood for, which is what its runs then use.
export function pickNextDefinition(
  base: TaskDefinition,
  asked: AskedSettings,
  facts: SettingFacts,
): NextDefinition {
  const choice =
    asked.actions === undefined
      ? ({ kind: 'choice', actions: base.actions } as const)
      : pickTaskChoice(asked.actions, facts);

  if (choice.kind === 'unknown') {
    const available = [...facts.tools.map((tool) => tool.name), ...facts.triggers];

    return refuseUnknownTools(choice.unknown, available);
  }

  if (facts.limits === null) {
    return { kind: 'refused', refusal: LIMITS_DAMAGED };
  }

  const over = findOverLimit(asked.limits ?? {}, facts.limits.max);

  if (over !== null) {
    return { kind: 'refused', refusal: { kind: 'over-limit', ...over } };
  }

  const actions =
    choice.actions?.map((action) => ({ name: action.name, source: action.source })) ?? null;

  const actionNames = pickActionNames({ actions });
  const askedUses = asked.limits?.uses;

  const uses =
    askedUses === undefined || askedUses === null
      ? {
          kind: 'uses' as const,
          uses: askedUses === null ? {} : pickStandingUses(base.limits.uses, actionNames),
        }
      : pickToolUses(askedUses, { tools: facts.tools, kept: base.limits.uses }, actionNames);

  if (uses.kind === 'unknown') {
    return { kind: 'refused', refusal: { kind: 'unknown-uses', unknown: [...uses.unknown] } };
  }

  const model = asked.model === undefined ? base.model : asked.model;

  if (typeof asked.model === 'string' && !facts.models.some((one) => one.name === asked.model)) {
    return {
      kind: 'refused',
      refusal: {
        kind: 'unknown-model',
        models: facts.models.map((one) => ({ name: one.name, about: one.about })),
      },
    };
  }

  if (facts.skills.kind === 'unknown') {
    return {
      kind: 'refused',
      refusal: {
        kind: 'unknown-skills',
        unknown: [...facts.skills.unknown],
        skills: [...facts.skills.skills],
      },
    };
  }

  const accounts =
    asked.accounts === undefined
      ? { kind: 'accounts' as const, accounts: base.accounts }
      : pickTaskAccounts(asked.accounts, facts.accounts, facts.onlyUses);

  if (accounts.kind === 'unknown') {
    return {
      kind: 'refused',
      refusal: { kind: 'unknown-accounts', unknown: accounts.unknown, accounts: accounts.accounts },
    };
  }

  const startsOn = asked.startsOn === undefined ? base.startsOn : asked.startsOn;
  const ownNotes = asked.ownNotes ?? base.ownNotes;

  if (ownNotes && startsOn === null) {
    return { kind: 'refused', refusal: { kind: 'own-notes-need-a-trigger' } };
  }

  // Whoever gives a task its tools or its accounts gives none past what they are held to themselves.
  const isGiving = asked.actions !== undefined || asked.accounts !== undefined;

  return {
    kind: 'next',
    definition: {
      actions,
      places: [...(asked.places ?? base.places)],
      context: {
        persona: asked.context?.persona ?? base.context.persona,
        memory: asked.context?.memory ?? base.context.memory,
      },
      limits: {
        turns: pickAsked(asked.limits?.turns, base.limits.turns),
        dollars: pickAsked(asked.limits?.dollars, base.limits.dollars),
        uses: { ...uses.uses },
      },
      report: asked.report ?? base.report,
      model,
      skills: asked.skills === undefined ? base.skills : toList(asked.skills),
      accounts: accounts.accounts,
      ownNotes,
      onlyUses: isGiving
        ? facts.onlyUses.map((limit) => ({ type: limit.type, in: [...limit.in] }))
        : base.onlyUses,
      startsOn,
    },
  };
}

function pickAsked<Value>(asked: Value | null | undefined, kept: Value | null): Value | null {
  return asked === undefined ? kept : asked;
}

function toList(names: readonly string[] | null): string[] | null {
  return names === null ? null : [...new Set(names)];
}
