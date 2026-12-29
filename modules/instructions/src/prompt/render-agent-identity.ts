import type { ThreadPromptFacts } from '../types.ts';

const MEMORY_TEXT = {
  off: 'You have no access to shared memory.',
  read: 'You can read shared memory.',
  write: 'You can write shared memory.',
  'read-write': 'You can read and write shared memory.',
} satisfies Record<ThreadPromptFacts['memory'], string>;

export function renderAgentIdentity(name: string, memory: ThreadPromptFacts['memory']): string {
  return `You are ${name}. ${MEMORY_TEXT[memory]}`;
}
