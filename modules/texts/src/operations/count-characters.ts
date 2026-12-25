const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

// Characters as a reader counts them, so an emoji made of several code points is one.
export function countCharacters(text: string): number {
  return [...segmenter.segment(text)].length;
}
