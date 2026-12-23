import { AGENT_STORY } from './agent-story.ts';
import { CODE_STORY } from './code-story.ts';
import { MODELS_STORY } from './models-story.ts';
import { REMINDERS_STORY } from './reminders-story.ts';
import { SANDBOXES_STORY } from './sandboxes-story.ts';
import { THREADS_STORY } from './threads-story.ts';
import type { StoryPart } from './types.ts';

// Every feature's part, each written on a store of its own.
export const STORY_PARTS: readonly StoryPart[] = [
  REMINDERS_STORY,
  MODELS_STORY,
  THREADS_STORY,
  AGENT_STORY,
  CODE_STORY,
  SANDBOXES_STORY,
];
