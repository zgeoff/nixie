import { formatSentenceStart } from '../../system/utils/format-sentence-start.ts';
import type { ShownPart } from './types.ts';

// Why the part isn't ready, or its note, as a sentence. null for a part that is well and has no note.
export function formatPartText(part: ShownPart): string | null {
  const text = part.isReady ? part.note : part.reason;

  if (text === undefined || text === '') {
    return null;
  }

  const sentence = formatSentenceStart(text);

  return /[.!?]$/u.test(sentence) ? sentence : `${sentence}.`;
}
