import type { DescriptionField } from '@heynixie/kernel';
import type { EntryWords, PageView } from '../types.ts';

interface FillCard {
  readonly view: Pick<PageView, 'controls' | 'origin' | 'picture'>;
  readonly words: EntryWords;
  readonly groupName: string;
  readonly submit: string;
}

// The lines of a fill's card: whose account it is, its group, the site, and the page with the pressed
// control marked.
export function buildFillFields(card: FillCard): readonly DescriptionField[] {
  const view = card.view;
  const words = card.words;
  const point = view.controls.find((control) => control.control === card.submit)?.point ?? null;

  return [
    { label: 'Entry', value: words.label },
    ...(words.username === null ? [] : [{ label: 'Username', value: words.username }]),
    { label: 'Group', value: card.groupName },
    { label: 'Site', value: view.origin },
    ...(view.picture === null
      ? []
      : [{ label: 'Page', file: view.picture, ...(point === null ? {} : { point }) }]),
  ];
}
