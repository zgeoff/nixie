import { match } from 'ts-pattern';
import { formatSentenceStart } from '../../system/utils/format-sentence-start.ts';
import type { ShownPart } from './types.ts';

// Why the part isn't ready, or its note, as a sentence. null for a part that is well and has no note.
export function formatPartText(part: ShownPart): string | null {
  const text = match(part)
    .with({ isReady: true }, (ready) => ready.note)
    .with({ isReady: false }, (failing) => failing.reason)
    .exhaustive();

  if (text === undefined || text === '') {
    return null;
  }

  const sentence = formatSentenceStart(text);

  return /[.!?]$/u.test(sentence) ? sentence : `${sentence}.`;
}
