import type { DescriptionField } from '@heynixie/kernel';
import type { EntryWords, PageView } from '../types.ts';

// The lines of a fill's card: whose account it is, the site, and the page with the pressed control
// marked.
export function buildFillFields(
  view: Pick<PageView, 'controls' | 'origin' | 'picture'>,
  words: EntryWords,
  submit: string,
): readonly DescriptionField[] {
  const point = view.controls.find((control) => control.control === submit)?.point ?? null;

  return [
    { label: 'Entry', value: words.label },
    ...(words.username === null ? [] : [{ label: 'Username', value: words.username }]),
    { label: 'Site', value: view.origin },
    ...(view.picture === null
      ? []
      : [{ label: 'Page', file: view.picture, ...(point === null ? {} : { point }) }]),
  ];
}
