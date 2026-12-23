import { MODELS_STORY } from './models-story.ts';
import { REMINDERS_STORY } from './reminders-story.ts';
import { RULES_STORY } from './rules-story.ts';
import type { StoryPart } from './types.ts';

// Every feature's part, in the order the story writes them.
export const STORY_PARTS: readonly StoryPart[] = [REMINDERS_STORY, MODELS_STORY, RULES_STORY];
