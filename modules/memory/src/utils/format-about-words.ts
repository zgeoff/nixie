import { flattenText } from './flatten-text.ts';

// Words of a note that another agent wrote about itself, with that agent's name, so no reader takes
// them for a note about itself.
export function formatAboutWords(words: string, aboutName: string | null): string {
  return aboutName === null
    ? words
    : `${words} (about ${flattenText(aboutName)}, in its own words)`;
}
