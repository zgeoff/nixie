import { TEXT_LIMITS } from '../constants.ts';
import type { ItemContent, Refused } from '../types.ts';

const invisible = /\p{Cf}/u;

// Refuses text over its subject's limit, an invisible format character that a reader of the
// memory can't see, such as a zero width space or a bidirectional override, and an end time
// that has passed.
export function pickContentRefusal(
  content: Omit<ItemContent, 'eventIDs'>,
  nowMs: number,
): Refused | undefined {
  const limit = TEXT_LIMITS[content.subject];

  if (content.text.length > limit) {
    return {
      kind: 'refused',
      code: 'TEXT_TOO_LONG',
      message: `text is ${content.text.length} characters; shorten it to at most ${limit} for subject ${content.subject}`,
    };
  }

  const fields = [
    { name: 'text', text: content.text },
    { name: 'gist', text: content.gist },
    { name: 'topic', text: content.topic },
    ...content.triggers.map((trigger) => ({ name: 'a trigger', text: trigger })),
  ];

  for (const field of fields) {
    const characters = field.text.match(/./gsu) ?? [];
    const position = characters.findIndex((character) => invisible.test(character));
    const codePoint = characters[position]?.codePointAt(0);

    if (codePoint !== undefined) {
      const character = `U+${codePoint.toString(16).toUpperCase().padStart(4, '0')}`;

      return {
        kind: 'refused',
        code: 'INVISIBLE_CHARACTER',
        message: `${field.name} holds the invisible character ${character} at position ${position + 1}; write it again without that character`,
      };
    }
  }

  if (content.untilMs !== null && content.untilMs <= nowMs) {
    return {
      kind: 'refused',
      code: 'UNTIL_PASSED',
      message: 'until has passed; set a later time, or null to keep the item with no end',
    };
  }

  return undefined;
}
