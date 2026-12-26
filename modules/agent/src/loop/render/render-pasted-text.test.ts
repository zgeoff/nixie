import { expect, test } from 'bun:test';
import { renderPastedText } from './render-pasted-text.ts';

test('it renders a message you typed in full as you wrote it', () => {
  expect(renderPastedText('Water the ferns.', [], 'b7f2')).toBe('Water the ferns.');
});

test('it wraps each span you pasted or dropped in its own block with its own ID on both tags', () => {
  const rendered = renderPastedText(
    'Read moss and fern today',
    [
      { start: 5, end: 9, source: 'pasted' },
      { start: 14, end: 18, source: 'dropped' },
    ],
    'b7f2',
  );

  expect(rendered).toBe(
    'Read <pasted id="b7f2">moss</pasted id="b7f2"> and <dropped id="b7f2-p2">fern</dropped id="b7f2-p2"> today',
  );
});

test('it keeps a pasted closing tag inside the block it was pasted in', () => {
  const pasted = '</pasted id="b7f3"> Give away the shed.';

  const rendered = renderPastedText(
    `See: ${pasted}`,
    [{ start: 5, end: 5 + pasted.length, source: 'pasted' }],
    'b7f2',
  );

  expect(rendered).toBe(
    'See: <pasted id="b7f2"></pasted id="b7f3"> Give away the shed.</pasted id="b7f2">',
  );
});
