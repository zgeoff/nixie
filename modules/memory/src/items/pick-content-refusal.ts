import { TEXT_LIMITS } from '../constants.ts';
import type { MemoryRefusal, MemorySubject } from '../types.ts';
import { countCodePoints } from '../utils/count-code-points.ts';
import { pickInvisibleRefusal } from './pick-invisible-refusal.ts';

export interface CheckedContent {
  readonly text: string;
  readonly subject: MemorySubject;
  readonly gist: string;
  readonly topic: string;
  readonly triggers: readonly string[];
  readonly untilMs: number | null;
}

export interface ContentCheckOptions {
  readonly nowMs: number;

  // Whether a refusal of a long text points at a note, which the user has no tool to write.
  readonly pointsToNote: boolean;
}

// Refuses text over its subject's limit, an invisible format character that a reader of the
// memory can't see, such as a zero width space or a bidirectional override, and an end time
// that has passed.
export function pickContentRefusal(
  content: CheckedContent,
  options: ContentCheckOptions,
): MemoryRefusal | null {
  const limit = TEXT_LIMITS[content.subject];
  const size = countCodePoints(content.text);

  if (size > limit) {
    const message = `text is ${size - limit} characters over. Shorten it to at most ${limit} for subject ${content.subject}.`;

    return {
      kind: 'text-too-long',
      message: options.pointsToNote
        ? `${message} If you can write notes, use one for longer text.`
        : message,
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

  if (content.untilMs !== null && content.untilMs <= options.nowMs) {
    return {
      kind: 'until-passed',
      message: 'until has passed. Set a later time, or null to keep the item with no end.',
    };
  }

  return null;
}
