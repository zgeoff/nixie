import { toPlainMarks } from './to-plain-marks.ts';

export interface ShownMemory {
  // The key that the block's opening words name.
  readonly key: string;

  // What nixie says of the item, by name, in the order shown.
  readonly attributes: readonly (readonly [name: string, value: string])[];
  readonly text: string;

  // what was said when an older item came up
  readonly quote?: string | undefined;
}

// One item as the assistant reads it: an element with what nixie says of it, around its words on one
// line. No words of memory can hold a tag, so none can end the element or start another.
export function renderMemory(memory: ShownMemory): string {
  const attributes = memory.attributes.map(([name, value]) => ` ${name}="${toPlainMarks(value)}"`);

  return [
    `<memory key="${memory.key}"${attributes.join('')}>`,
    toPlainLine(memory.text),
    ...(memory.quote === undefined ? [] : [`<quote>${toPlainLine(memory.quote)}</quote>`]),
    `</memory key="${memory.key}">`,
  ].join('\n');
}

function toPlainLine(text: string): string {
  return toPlainMarks(text)
    .replaceAll(/[\s\p{Cc}]+/gu, ' ')
    .trim();
}
