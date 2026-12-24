import type { MemoryRefusal, RefusalKind } from '../types.ts';

const SENTENCES: Readonly<Record<RefusalKind, string>> = {
  'not-found': 'The item is gone.',
  stale: 'The item changed since it was read.',
  'unknown-source': 'It names a source that is unknown or forgotten.',
  'text-too-long': 'The text is too long.',
  'invisible-character': 'It holds an invisible character.',
  'until-passed': 'The end time has passed.',
  'pinned-full': 'The pinned core has no room for the item. Unpin another item first.',
  'not-active': 'The item is retired.',
  'not-retired': 'The item is not retired.',
  unchanged: 'The item is that way already.',
  damaged: 'nixie cannot read the item. It can still be forgotten.',
  'own-notes-not-allowed': 'This task may not write notes about the assistant.',
  'empty-move': 'No item has that topic.',
  'same-topic': 'Every item is under that topic already.',
  'topic-too-long': 'An item would get a topic that is too long.',
  'pinned-subject-move': 'A pinned item keeps its subject. Unpin it first.',
  'stale-items': 'Some items changed since the page showed them, so nothing was forgotten.',
};

// Why a change of memory did nothing, on the user's own pages. The refusal's message tells a model what
// to call next. A script of the assistant's reads this sentence too, so it calls nobody "you".
export function describeMemoryRefusal(refusal: MemoryRefusal): string {
  return SENTENCES[refusal.kind];
}
