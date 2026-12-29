import invariant from 'tiny-invariant';
import { INSTRUCTIONS_NAME, PERSONA_NAME, TEMPLATE_PART } from '../constants.ts';
import type {
  AddedContext,
  AddedPrompt,
  InstructionsOptions,
  PromptEntry,
  PromptRegistry,
} from '../types.ts';
import { buildSessionPrompt } from './build-session-prompt.ts';
import { sharedPrompt } from './shared-prompt.ts';
import { taskPrompt } from './task-prompt.ts';

const OWN_NAMES: ReadonlySet<string> = new Set([
  PERSONA_NAME,
  INSTRUCTIONS_NAME,
  'shared',
  'session',
  'task',
]);

export function buildPromptRegistry(
  options: Pick<InstructionsOptions, 'placements' | 'safetyDelivered' | 'prompts'>,
): PromptRegistry {
  const added = Object.entries(options.prompts ?? {});
  const taken = added.find(([name]) => OWN_NAMES.has(name));

  invariant(
    taken === undefined,
    () => `instructions has its own ${taken?.[0] ?? ''}; give the added prompt another name`,
  );

  return {
    shared: sharedPrompt,
    session: buildSessionPrompt(options),
    task: taskPrompt,
    added: Object.fromEntries(added.map(([name, prompt]) => [name, buildAddedEntry(prompt)])),
  };
}

function buildAddedEntry(prompt: AddedPrompt): PromptEntry<AddedContext> {
  invariant(
    !(TEMPLATE_PART in prompt.parts),
    `${TEMPLATE_PART} names the layout, so no part can take the name`,
  );

  return {
    paths: prompt.values,
    buildValues: (context) => ({ ...context.values, persona: context.persona.trim() }),
    parts: Object.fromEntries(Object.entries(prompt.parts).map(([name, text]) => [name, { text }])),
    template: prompt.template,
  };
}
