import type { ThreadPromptFacts } from '../types.ts';

const SAME_MEMORIES = 'Every agent with access to it sees the same memories.';

const MEMORY_TEXT = {
  off: 'You have no access to shared memory.',
  read: `You can read shared memory. ${SAME_MEMORIES}`,
  write: `You can write shared memory. ${SAME_MEMORIES}`,
  'read-write': `You can read and write shared memory. ${SAME_MEMORIES}`,
} satisfies Record<ThreadPromptFacts['memory'], string>;

export function renderAgentIdentity(name: string, memory: ThreadPromptFacts['memory']): string {
  return `You are ${name}. ${MEMORY_TEXT[memory]}`;
}
