import { findOverLimit } from '../../limits/find-over-limit.ts';
import { refuseUnknownTools } from '../../operations/refuse-unknown-tools.ts';
import { pickTaskAccounts } from '../choice/pick-task-accounts.ts';
import { pickTaskChoice } from '../choice/pick-task-choice.ts';
import type { WholeDefinition } from '../state/stored-definition.ts';
import type { TaskAction } from '../types.ts';
import { LIMITS_DAMAGED } from './setting-refusal.ts';
import type { SettingRefusal } from './setting-refusal.ts';
import type { AskedSettings, SettingFacts } from './types.ts';

export type NextDefinition =
  | { readonly kind: 'next'; readonly definition: WholeDefinition }
  | { readonly kind: 'refused'; readonly refusal: SettingRefusal };

// What a task is given once a call has its way, or why it can't. Each name is looked up once, here, and
// the task keeps what the name stood for, which is what its runs then use.
export function pickNextDefinition(
  base: WholeDefinition,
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

  const hasMemory = asked.context?.memory ?? base.context.memory;

  const misplaced =
    asked.actions === undefined ? null : findMisplacedTools(choice.actions ?? [], hasMemory, facts);

  if (misplaced !== null) {
    return { kind: 'refused', refusal: misplaced };
  }

  if (facts.limits === null) {
    return { kind: 'refused', refusal: LIMITS_DAMAGED };
  }

  const over = findOverLimit(asked.limits ?? {}, facts.limits.max);

  if (over !== null) {
    return { kind: 'refused', refusal: { kind: 'over-limit', ...over } };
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
      actions:
        choice.actions?.map((action) => ({ name: action.name, source: action.source })) ?? null,
      places: [...(asked.places ?? base.places)],
      context: { persona: asked.context?.persona ?? base.context.persona, memory: hasMemory },
      limits: {
        turns: pickAsked(asked.limits?.turns, base.limits.turns),
        dollars: pickAsked(asked.limits?.dollars, base.limits.dollars),
      },
      report: asked.report ?? base.report,
      model,
      skills: [...new Set(asked.skills ?? base.skills)],
      accounts: accounts.accounts,
      ownNotes,
      onlyUses: isGiving
        ? facts.onlyUses.map((limit) => ({ type: limit.type, in: [...limit.in] }))
        : base.onlyUses,
      startsOn,
    },
  };
}

// Why a list can't name the tools it does, because another setting decides on them, or null.
function findMisplacedTools(
  actions: readonly TaskAction[],
  hasMemory: boolean,
  facts: Pick<SettingFacts, 'settingTools' | 'tools'>,
): SettingRefusal | null {
  const settingTools = facts.settingTools;

  const collectNamed = (operations: readonly string[]) =>
    actions
      .filter((action) => operations.includes(action.name))
      .map(
        (action) => facts.tools.find((tool) => tool.operation === action.name)?.name ?? action.name,
      );

  const ofSkills = collectNamed(settingTools.skillReads);

  if (ofSkills.length > 0) {
    return {
      kind: 'skill-tools',
      tools: ofSkills,
      sentence: `Leave ${ofSkills.join(' and ')} out of actions. A task gets it with its skills, so name those in skills.`,
    };
  }

  const ofMemory = hasMemory
    ? []
    : collectNamed([...settingTools.memoryReads, ...settingTools.memoryWrites]);

  return ofMemory.length === 0
    ? null
    : {
        kind: 'memory-tools',
        tools: ofMemory,
        sentence: `A task without memory can't use ${ofMemory.join(' or ')}. Leave that out of actions, or let the task have memory.`,
      };
}

function pickAsked<Value>(asked: Value | null | undefined, kept: Value | null): Value | null {
  return asked === undefined ? kept : asked;
}
