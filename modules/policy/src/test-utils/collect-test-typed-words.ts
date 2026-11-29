import type { ConsentMessage } from '../types';

const space = /\s/u;

// Stands in for the server's typed segments: each typed span, less any word that the span only
// starts or ends, because a pasted continuation makes the user's word longer than what they typed.
export function collectTestTypedWords(message: ConsentMessage): readonly string[] {
  return message.spans
    .filter((span) => span.source === 'typed')
    .map((span) => {
      const typed = message.text.slice(span.start, span.end);
      const startsMidWord = span.start > 0 && !space.test(message.text.charAt(span.start - 1));

      const endsMidWord =
        span.end < message.text.length && !space.test(message.text.charAt(span.end));

      const afterFirstWord = startsMidWord ? typed.search(space) : 0;
      const trimmed = afterFirstWord === -1 ? '' : typed.slice(afterFirstWord);

      return endsMidWord ? trimmed.replace(/\S*$/u, '') : trimmed;
    })
    .filter((segment) => segment.trim() !== '');
}
