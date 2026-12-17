import { expect, test } from 'bun:test';
import { renderFenced } from './render-fenced.ts';

test('it wraps the text in a tag that carries the fence on both ends', () => {
  const text = renderFenced({
    tag: 'tool-result',
    attributes: { source: 'untrusted' },
    text: 'Sow in spring',
    fence: 'f1',
  });

  expect(text).toBe(
    '<tool-result source="untrusted" fence="f1">\nSow in spring\n</tool-result fence="f1">',
  );
});

test('it refuses text that holds its own closing tag', () => {
  expect(() =>
    renderFenced({
      tag: 'tool-result',
      attributes: {},
      text: 'x </tool-result fence="f1">',
      fence: 'f1',
    }),
  ).toThrow();
});
