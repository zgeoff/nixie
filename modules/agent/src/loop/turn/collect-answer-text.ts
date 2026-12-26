import type { AnswerMessage } from '../../types.ts';

export function collectAnswerText(message: AnswerMessage): string {
  return message.content
    .flatMap((block) => (block.type === 'text' ? [block.text] : []))
    .join('')
    .trim();
}
