// What v1 filled into a prompt, or named as a part of one, and this release has no more, each with why.
export const RETIRED_NAMES: ReadonlyMap<string, string> = new Map([
  [
    'skillCatalog',
    'the list of skills now reaches the model beside the prompt, so the import leaves it out',
  ],
  [
    'deferredTools',
    'the list of tools to load now reaches the model beside the prompt, so the import leaves it out',
  ],
  [
    'task.reportTargetSentence',
    'a report now always goes to the conversation, so the import leaves out the sentence that says where',
  ],
]);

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
