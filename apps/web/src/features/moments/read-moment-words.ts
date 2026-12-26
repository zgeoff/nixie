import type { ReadAct } from '../../system/modules/types.ts';
import type { MomentRead } from './types.ts';

// The words that a moment holds of its own: the first page, with the reflections of every page, which
// come before the conversation.
export async function readMomentWords(momentID: string, read: ReadAct): Promise<MomentRead> {
  const first = await read('moments.read', { momentID });

  const reflections = [...first.reflections];
  let page = first;

  while (page.entries.length === 0 && page.next !== null) {
    page = await read('moments.read', { momentID, after: page.next });

    reflections.push(...page.reflections);
  }

  return { ...first, reflections };
}
