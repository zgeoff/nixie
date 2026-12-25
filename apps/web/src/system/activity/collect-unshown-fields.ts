import { isRecord } from '@zgeoff/std';
import type { ActionRecord } from './types.ts';

export type SummaryField = NonNullable<ActionRecord['summary']>['fields'][number];

// What an open row says already: its sentence, and the values that the action was given and returned.
export interface ShownWords {
  readonly sentence: string;
  readonly values: readonly unknown[];
}

// The lines of an action's summary whose value the open row doesn't show yet, such as the site that a
// send contacts.
export function collectUnshownFields(
  fields: readonly SummaryField[],
  shown: ShownWords,
): readonly SummaryField[] {
  const texts = new Set(shown.values.flatMap((value) => collectTexts(value)));

  return fields.filter(
    (field) => !texts.has(field.value.trim()) && !isQuoted(shown.sentence, field.value.trim()),
  );
}

// Each text and number inside a value. A summary writes a list as one line, so a list counts whole too.
function collectTexts(value: unknown): readonly string[] {
  if (typeof value === 'string' || typeof value === 'number') {
    return [String(value).trim()];
  }

  if (Array.isArray(value)) {
    const items: readonly unknown[] = value;
    const texts = items.filter((item) => typeof item === 'string');

    const joined =
      texts.length === items.length
        ? [', ', ' ', '\n'].map((separator) => texts.join(separator).trim())
        : [];

    return [...joined, ...items.flatMap((item) => collectTexts(item))];
  }

  return isRecord(value) ? Object.values(value).flatMap((item) => collectTexts(item)) : [];
}

// Whether the sentence holds the value as words of their own. An address that goes on, such as with a
// port or a path, is another one.
function isQuoted(sentence: string, value: string): boolean {
  return (
    value !== '' &&
    sentence
      .split(value)
      .some(
        (before, index, parts) =>
          index < parts.length - 1 &&
          /(?:^|[\s"“'‘(])$/u.test(before) &&
          /^["”'’),.;:!?]*(?:\s|$)/u.test(parts[index + 1] ?? ''),
      )
  );
}
