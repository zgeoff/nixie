import type { PromptID } from '../types.ts';

export const PROMPT_IDS = ['session', 'task'] as const satisfies readonly PromptID[];
export const TEMPLATE_PATH_PATTERN = /\{\{(?<path>.*?)\}\}/gu;

// The v1 slots and parts that this release dropped, with how to fix an override that uses one.
export const RETIRED_NAMES: Readonly<Record<string, string>> = {
  skillCatalog: 'the skill list now reaches the model beside the conversation, so remove it',
  deferredTools:
    'the list of tools to load now reaches the model beside the conversation, so remove it',
};
