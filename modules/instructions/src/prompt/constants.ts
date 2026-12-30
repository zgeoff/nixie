import type { PromptID } from '../types.ts';

export const PROMPT_IDS = ['shared', 'session', 'task'] as const satisfies readonly PromptID[];
export const TEMPLATE_PATH_PATTERN = /\{\{(?<path>.*?)\}\}/gu;
