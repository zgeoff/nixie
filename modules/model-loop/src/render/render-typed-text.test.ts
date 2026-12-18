import { expect, test } from 'bun:test';
import { renderTypedText } from './render-typed-text.ts';

test('it fences each pasted or dropped part, and leaves the typed words bare', () => {
  const rendered = renderTypedText(
    'Is this right? Sow in May. And this? Sow in June.',
    [
      { start: 37, end: 49, source: 'dropped' },
      { start: 15, end: 26, source: 'pasted' },
    ],
    'b-7',
  );

  expect(rendered).toBe(
    'Is this right? <pasted id="b-7">Sow in May.</pasted id="b-7"> And this? <dropped id="b-7">Sow in June.</dropped id="b-7">',
  );
});

test.each([
  ['none', undefined],
  ['one past the end', [{ start: 2, end: 99, source: 'pasted' }]],
  [
    'two that overlap',
    [
      { start: 0, end: 4, source: 'pasted' },
      { start: 2, end: 6, source: 'pasted' },
    ],
  ],
])('it leaves the text as it is for spans with %s', (_name, spans) => {
  expect(renderTypedText('Sow in May.', spans, 'b-7')).toBe('Sow in May.');
});
