const MAX_LINE = 80;

const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' });

// The first line of a message, short enough to name a thread or a check by.
export function pickFirstLine(text: string): string {
  const [line = ''] = text.trim().split('\n');

  return Iterator.from(segmenter.segment(line))
    .take(MAX_LINE)
    .map((part) => part.segment)
    .toArray()
    .join('');
}
