import type { ThreadPromptFacts } from '../types.ts';

const OWN_ITEMS =
  'Your memories, notes and moments are your own, unless they are marked system, which every agent sees.';

const MEMORY_TEXT = {
  off: 'You have no access to memory. Your notes and moments are your own, unless they are marked system, which every agent sees.',
  read: `You can read memory. ${OWN_ITEMS}`,
  write: `You can write memory. ${OWN_ITEMS}`,
  'read-write': `You can read and write memory. ${OWN_ITEMS}`,
} satisfies Record<ThreadPromptFacts['memory'], string>;

export function renderAgentIdentity(name: string, memory: ThreadPromptFacts['memory']): string {
  return `You are ${name}. ${MEMORY_TEXT[memory]}`;
}
