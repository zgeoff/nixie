import { pickKeysym } from './pick-keysym.ts';

// The keys that type the text: a line break is Enter. Any character outside ASCII is left out, because
// Chromium on the desktop drops a typed one.
export function buildPasteKeys(text: string): number[] {
  return [...text.replaceAll(/\r\n?/gu, '\n')].flatMap((character) => {
    const keysym = pickPastedKeysym(character);

    return keysym === null ? [] : [keysym];
  });
}

function pickPastedKeysym(character: string): number | null {
  if (character === '\n') {
    return pickKeysym('Enter');
  }

  if (character === '\t') {
    return pickKeysym('Tab');
  }

  return character > '~' ? null : pickKeysym(character);
}
