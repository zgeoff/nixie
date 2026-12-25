import { RETIRED_NAMES } from '../constants.ts';

export interface RewrittenPrompt {
  readonly text: string;

  // why each kind of slot went, once however often it was there
  readonly dropped: readonly string[];
}

const SLOT = /\{\{(?<path>.*?)\}\}/gu;

// A prompt's text without the slots that this release can't fill. Any other slot stays, for the
// operation to check.
export function rewriteRetiredSlots(text: string): RewrittenPrompt {
  const dropped = new Set<string>();

  const rewritten = text.replaceAll(SLOT, (slot, path: string) => {
    const reason = RETIRED_NAMES.get(path.trim().replace(/^parts\./u, ''));

    if (reason === undefined) {
      return slot;
    }

    dropped.add(reason);

    return '';
  });

  return { text: rewritten, dropped: [...dropped] };
}
