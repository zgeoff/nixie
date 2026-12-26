import type { AnswerMessage } from '../../types.ts';

// An answer of words alone, which names no provider that could have signed it.
export function buildTextAnswer(text: string): AnswerMessage {
  return {
    role: 'assistant',
    content: [{ type: 'text', text }],
    source: { provider: 'nixie', api: 'transcript', model: 'transcript' },
  };
}
