import { renderPlainValue } from '../mandate/render-plain-value.ts';
import { renderQuoted } from '../mandate/render-quoted.ts';
import { renderPlaces } from './render-places.ts';
import type { RuledTask } from './types.ts';

interface CardField {
  readonly label: string;
  readonly value: string;
}

// What a task has, as its card lists it. A change shows each part that differs before and after.
export function collectTaskFields(task: RuledTask): readonly CardField[] {
  const agreed = task.agreed ?? null;
  const places = renderPlaces(task.places);
  const hadPlaces = agreed === null ? places : renderPlaces(agreed.places);
  const tools = task.operations.join(', ');
  const hadTools = agreed === null ? tools : agreed.operations.join(', ');

  return [
    ...(tools === '' && hadTools === ''
      ? []
      : [{ label: 'Tools', value: renderChange(hadTools, tools) }]),
    ...(places === '' && hadPlaces === ''
      ? []
      : [{ label: 'Places', value: renderChange(hadPlaces, places) }]),
    ...(task.settings ?? []).map((setting) => {
      const after = renderEntries(setting.after);
      const before = setting.before === null ? after : renderEntries(setting.before);

      return { label: setting.label, value: renderChange(before, after) };
    }),
  ];
}

function renderChange(before: string, after: string): string {
  return before === after ? toShown(after) : `from ${toShown(before)} to ${toShown(after)}`;
}

function toShown(value: string): string {
  return value === '' ? 'none' : value;
}

function renderEntries(entries: readonly string[]): string {
  return entries.map((entry) => renderEntry(entry)).join(', ');
}

const AMOUNT = /^\$\d+(?:\.\d+)?$/u;

// The card's own words for a list with nothing in it, and between the two sides of a change.
const CARD_WORD = /^(?:none|from|to)$/iu;

function renderEntry(entry: string): string {
  if (AMOUNT.test(entry)) {
    return entry;
  }

  return CARD_WORD.test(entry) ? renderQuoted(entry) : renderPlainValue(entry);
}
