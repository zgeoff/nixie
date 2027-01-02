import invariant from 'tiny-invariant';
import { INSTRUCTIONS_NAME, PERSONA_NAME, TEMPLATE_PART } from '../constants.ts';
import type { AddedPrompt, InstructionsOptions, PromptRegistry, PromptShape } from '../types.ts';
import { sharedPrompt } from './shared-prompt.ts';

// Saved edits can name session and task, so no added prompt may take either.
const OWN_NAMES: ReadonlySet<string> = new Set([
  PERSONA_NAME,
  INSTRUCTIONS_NAME,
  'shared',
  'session',
  'task',
]);

export function buildPromptRegistry(options: Pick<InstructionsOptions, 'prompts'>): PromptRegistry {
  const added = Object.entries(options.prompts ?? {});
  const taken = added.find(([name]) => OWN_NAMES.has(name));

  invariant(
    taken === undefined,
    () => `instructions has its own ${taken?.[0] ?? ''}; give the added prompt another name`,
  );

  return {
    shared: sharedPrompt,
    added: Object.fromEntries(added.map(([name, prompt]) => [name, buildAddedEntry(prompt)])),
  };
}

function buildAddedEntry(prompt: AddedPrompt): PromptShape {
  invariant(
    !(TEMPLATE_PART in prompt.parts),
    `${TEMPLATE_PART} names the layout, so no part can take the name`,
  );

  return {
    paths: prompt.values,
    parts: Object.fromEntries(Object.entries(prompt.parts).map(([name, text]) => [name, { text }])),
    template: prompt.template,
  };
}
