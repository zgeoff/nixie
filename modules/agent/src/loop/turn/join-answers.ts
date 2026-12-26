import type { ModelMessage } from '../../types.ts';
import { buildTextAnswer } from './build-text-answer.ts';
import { collectAnswerText } from './collect-answer-text.ts';

// Answers with no message between them become one, because some models refuse two in a row. They
// stand so once the tool uses and results between them are left out.
export function joinAnswers(messages: readonly ModelMessage[]): ModelMessage[] {
  const joined: ModelMessage[] = [];

  for (const message of messages) {
    const last = joined.at(-1);

    if (last?.role === 'assistant' && message.role === 'assistant') {
      const text = `${collectAnswerText(last)}\n\n${collectAnswerText(message)}`;

      joined.splice(-1, 1, buildTextAnswer(text));
    } else {
      joined.push(message);
    }
  }

  return joined;
}
