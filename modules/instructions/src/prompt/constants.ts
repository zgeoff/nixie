import type { PromptID } from '../types.ts';

export const PROMPT_IDS = ['session', 'task'] as const satisfies readonly PromptID[];
export const TEMPLATE_PATH_PATTERN = /\{\{(?<path>.*?)\}\}/gu;

// The slots and parts that an imported override may name and no prompt has, with how to fix such an
// override.
export const RETIRED_NAMES: Readonly<Record<string, string>> = {
  skillCatalog: 'the skill list now reaches the model beside the conversation, so remove it',
  deferredTools:
    'the list of tools to load now reaches the model beside the conversation, so remove it',
};
