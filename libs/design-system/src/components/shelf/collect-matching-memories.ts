import type { Memory } from '../types.ts';

// The memories whose title or whole memory holds the words, ignoring case and the spaces at the
// ends. No words match every memory.
export function collectMatchingMemories(memories: readonly Memory[], words: string): Memory[] {
  const sought = words.trim().toLowerCase();

  return memories.filter(
    (memory) =>
      memory.title.toLowerCase().includes(sought) || memory.text.toLowerCase().includes(sought),
  );
}
