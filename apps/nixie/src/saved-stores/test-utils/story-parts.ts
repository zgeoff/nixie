import { AGENT_STORY } from './agent-story.ts';
import { AGENT_TRANSCRIPT_STORY } from './agent-transcript-story.ts';
import { AGENTS_STORY } from './agents-story.ts';
import { BACKUPS_STORY } from './backups-story.ts';
import { CALLS_STORY } from './calls-story.ts';
import { CODE_STORY } from './code-story.ts';
import { CODING_STORY } from './coding-story.ts';
import { COMPUTER_STORY } from './computer-story.ts';
import { CONVERSATION_STORY } from './conversation-story.ts';
import { CONVERSATION_THREADS_STORY } from './conversation-threads-story.ts';
import { DEVICES_STORY } from './devices-story.ts';
import { FILES_STORY } from './files-story.ts';
import { GOOGLE_STORY } from './google-story.ts';
import { IMAGES_LIBRARY_STORY } from './images-library-story.ts';
import { IMAGES_STORY } from './images-story.ts';
import { INSTRUCTIONS_STORY } from './instructions-story.ts';
import { KERNEL_HOST_STORY } from './kernel-host-story.ts';
import { KERNEL_STORY } from './kernel-story.ts';
import { LOCKED_SECRETS_STORY } from './locked-secrets-story.ts';
import { MAIL_SENDS_STORY } from './mail-sends-story.ts';
import { MAIL_STORY } from './mail-story.ts';
import { MCP_STORY } from './mcp-story.ts';
import { MEMORY_STORY } from './memory-story.ts';
import { MODELS_STORY } from './models-story.ts';
import { MOMENTS_STORY } from './moments-story.ts';
import { NOTEBOOK_STORY } from './notebook-story.ts';
import { NOTIFICATIONS_STORY } from './notifications-story.ts';
import { PLACES_STORY } from './places-story.ts';
import { RECORDINGS_STORY } from './recordings-story.ts';
import { REMINDERS_STORY } from './reminders-story.ts';
import { RULES_STORY } from './rules-story.ts';
import { SANDBOXES_STORY } from './sandboxes-story.ts';
import { SCREENS_STORY } from './screens-story.ts';
import { SCRIPTS_STORY } from './scripts-story.ts';
import { SECRETS_STORY } from './secrets-story.ts';
import { SKILLS_STORY } from './skills-story.ts';
import { SPENDING_STORY } from './spending-story.ts';
import { TASK_CARDS_STORY } from './task-cards-story.ts';
import { TASK_TIMES_STORY } from './task-times-story.ts';
import { TASK_WORK_STORY } from './task-work-story.ts';
import { TASKS_STORY } from './tasks-story.ts';
import { TEXTS_STORY } from './texts-story.ts';
import { THREAD_TASKS_STORY } from './thread-tasks-story.ts';
import { THREADS_STORY } from './threads-story.ts';
import { TIME_STORY } from './time-story.ts';
import { TIMERS_STORY } from './timers-story.ts';
import type { StoryPart } from './types.ts';
import { VAULT_ENTRIES_STORY } from './vault-entries-story.ts';
import { WALLET_STORY } from './wallet-story.ts';
import { WEB_STORY } from './web-story.ts';

// Every feature's part, each written on a store of its own.
export const STORY_PARTS: readonly StoryPart[] = [
  REMINDERS_STORY,
  MODELS_STORY,
  SPENDING_STORY,
  RECORDINGS_STORY,
  IMAGES_STORY,
  IMAGES_LIBRARY_STORY,
  NOTIFICATIONS_STORY,
  CALLS_STORY,
  THREADS_STORY,
  THREAD_TASKS_STORY,
  AGENT_STORY,
  AGENT_TRANSCRIPT_STORY,
  AGENTS_STORY,
  NOTEBOOK_STORY,
  PLACES_STORY,
  TEXTS_STORY,
  SKILLS_STORY,
  INSTRUCTIONS_STORY,
  MEMORY_STORY,
  MOMENTS_STORY,
  RULES_STORY,
  DEVICES_STORY,
  SECRETS_STORY,
  MCP_STORY,
  LOCKED_SECRETS_STORY,
  VAULT_ENTRIES_STORY,
  WALLET_STORY,
  FILES_STORY,
  TIMERS_STORY,
  TIME_STORY,
  CONVERSATION_STORY,
  CONVERSATION_THREADS_STORY,
  TASKS_STORY,
  TASK_CARDS_STORY,
  TASK_TIMES_STORY,
  TASK_WORK_STORY,
  CODE_STORY,
  CODING_STORY,
  COMPUTER_STORY,
  SCREENS_STORY,
  SCRIPTS_STORY,
  SANDBOXES_STORY,
  KERNEL_STORY,
  KERNEL_HOST_STORY,
  BACKUPS_STORY,
  WEB_STORY,
  MAIL_STORY,
  MAIL_SENDS_STORY,
  GOOGLE_STORY,
];
