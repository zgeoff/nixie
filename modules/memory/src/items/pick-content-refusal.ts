import { TEXT_LIMITS } from '../constants.ts';
import type { MemoryRefusal, MemorySubject } from '../types.ts';
import { pickInvisibleRefusal } from './pick-invisible-refusal.ts';

export interface CheckedContent {
  readonly text: string;
  readonly subject: MemorySubject;
  readonly gist: string;
  readonly topic: string;
  readonly triggers: readonly string[];
  readonly untilMs: number | null;
}

// Refuses text over its subject's limit, an invisible format character that a reader of the
// memory can't see, such as a zero width space or a bidirectional override, and an end time
// that has passed.
export function pickContentRefusal(content: CheckedContent, nowMs: number): MemoryRefusal | null {
  const limit = TEXT_LIMITS[content.subject];

  if (content.text.length > limit) {
    return {
      kind: 'text-too-long',
      message: `text is ${content.text.length - limit} characters over. Shorten it to at most ${limit} for subject ${content.subject}.`,
    };
  }

  const invisible = pickInvisibleRefusal([
    { name: 'text', text: content.text },
    { name: 'gist', text: content.gist },
    { name: 'topic', text: content.topic },
    ...content.triggers.map((trigger) => ({ name: 'a trigger', text: trigger })),
  ]);

  if (invisible !== null) {
    return invisible;
  }

  if (content.untilMs !== null && content.untilMs <= nowMs) {
    return {
      kind: 'until-passed',
      message: 'until has passed. Set a later time, or null to keep the item with no end.',
    };
  }

  return null;
}
