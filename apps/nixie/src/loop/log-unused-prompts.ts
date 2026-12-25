import type { Log } from '@heynixie/kernel';

// One line for every prompt whose built-in words serve because yours name something that is gone, and
// none when there is none.
export function logUnusedPrompts(log: Log, prompts: readonly string[]): void {
  if (prompts.length > 0) {
    log('prompts.unused', { prompts: prompts.join(', ') }, 'warn');
  }
}
