import type { PromptContexts, PromptEntry } from '../types.ts';
import { SAFETY_TEXT } from './safety-text.ts';

export const sharedPrompt: PromptEntry<PromptContexts['shared']> = {
  paths: ['owner.name'],
  buildValues: (context) => ({ 'owner.name': context.owner.name }),
  parts: {
    explanation: {
      text: `You can work in several threads at once. Each thread has its own context. You don't automatically see what happens in your other threads. With a read tool, you can look them up.

Each time you work, nixie assembles the context available to you and sends it to a model. Different threads can use different models.

Changing threads or models doesn't change your identity or your tools.

Other agents may also exist in nixie. Each has its own identity and configuration.

Each message shows who wrote it, and which thread it came from if that isn't this one.`,
    },
    safety: { text: SAFETY_TEXT },
  },
  template: '{{ parts.explanation }}{{ parts.safety }}',
};
