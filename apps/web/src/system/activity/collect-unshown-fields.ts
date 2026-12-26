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
  const texts = shown.values.flatMap((value) => collectTexts(value, null));

  return fields.filter((field) => {
    const value = field.value.trim();

    return (
      !texts.some(
        (shownText) => shownText.text === value && isNamed(field.label, shownText.name),
      ) && !isQuoted(shown.sentence, value)
    );
  });
}

interface ShownText {
  readonly text: string;

  // The field that a number or a yes or no came from, as another one can be equal and mean something
  // else. null for a text, a list or an object, which says enough by itself.
  readonly name: string | null;
}

// Each value inside a value, in the ways that a summary writes it: a list as one line, and a list or an
// object as JSON.
function collectTexts(value: unknown, name: string | null): readonly ShownText[] {
  if (typeof value === 'string') {
    return [{ text: value.trim(), name: null }];
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    return name === null ? [] : [{ text: String(value), name }];
  }

  if (Array.isArray(value)) {
    const items: readonly unknown[] = value;
    const texts = items.filter((item) => typeof item === 'string');

    const joined =
      texts.length === items.length ? [', ', ' ', '\n'].map((between) => texts.join(between)) : [];

    return [
      ...[...joined, JSON.stringify(value)].map((text) => ({ text: text.trim(), name: null })),
      ...items.flatMap((item) => collectTexts(item, name)),
    ];
  }

  return isRecord(value)
    ? [
        { text: JSON.stringify(value), name: null },
        ...Object.entries(value).flatMap(([field, item]) => collectTexts(item, field)),
      ]
    : [];
}

// Whether the label ends with the name of the field, such as Times for times and Input dryRun for dryRun.
// One that goes on is about something else, such as Versions that go beside a version. A number under
// other words shows twice, because a line that goes missing tells nobody.
function isNamed(label: string, name: string | null): boolean {
  return name === null || toPlainName(label).endsWith(toPlainName(name));
}

function toPlainName(text: string): string {
  return text.toLowerCase().replaceAll(/[\s_-]/gu, '');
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
