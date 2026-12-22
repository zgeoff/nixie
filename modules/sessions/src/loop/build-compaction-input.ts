import type { ModelInput } from '@heynixie/wire/loop';

// The transcript's input as the last request sent it, with the compaction instruction after it, so the provider reads the
// transcript from its cache. The instruction joins a user message that ends the transcript as one
// more text block, and follows any other last message as a user message of its own.
export function buildCompactionInput(input: ModelInput, instruction: string): ModelInput {
  const last = input.messages.at(-1);
  const block = { type: 'text' as const, text: instruction };

  if (last?.role === 'user') {
    return {
      ...input,
      messages: [...input.messages.slice(0, -1), { ...last, content: [...last.content, block] }],
    };
  }

  return { ...input, messages: [...input.messages, { role: 'user', content: [block] }] };
}
