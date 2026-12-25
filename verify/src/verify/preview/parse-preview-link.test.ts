import { expect, test } from 'bun:test';
import { parsePreviewLink } from './parse-preview-link.ts';

test('it reads the link from the preview comment', () => {
  const comments = [
    { author: 'fern-hollow', body: 'Looks good to me.' },
    {
      author: 'zgeoff-stickybeak[bot]',
      body: '<!-- preview -->\n**Preview:** [open](https://previews.example/open/pv_k7m2) to run `3f9a1c2`. A push updates it the next time you\nopen it.',
    },
  ];

  expect(parsePreviewLink(comments)?.href).toBe('https://previews.example/open/pv_k7m2');
});

test('it returns null once the comment says the preview ended', () => {
  const comments = [
    { author: 'zgeoff-stickybeak[bot]', body: '<!-- preview -->\n**Preview:** ended.' },
  ];

  expect(parsePreviewLink(comments)).toBeNull();
});

test('it returns null when no comment holds the preview marker', () => {
  const comments = [
    {
      author: 'zgeoff-stickybeak[bot]',
      body: '**Preview:** [open](https://previews.example/open/pv_k7m2) to run `3f9a1c2`.',
    },
  ];

  expect(parsePreviewLink(comments)).toBeNull();
});

test("it returns null for the old preview bot's comment", () => {
  const comments = [
    {
      author: 'zgeoff-preview-bot[bot]',
      body: '<!-- cloud-preview -->\n**Preview:** http://previews.example:8417/octo/garden/12\n\nOpening the link boots it.',
    },
  ];

  expect(parsePreviewLink(comments)).toBeNull();
});

test.each([['fern-hollow'], ['zgeoff-stickybeak'], [null]])(
  'it ignores a later preview comment from the author %p',
  (author) => {
    const comments = [
      {
        author: 'zgeoff-stickybeak[bot]',
        body: '<!-- preview -->\n**Preview:** [open](https://previews.example/open/pv_k7m2) to run `3f9a1c2`.',
      },
      {
        author,
        body: '<!-- preview -->\n**Preview:** [open](https://other.example/open/pv_k7m2) to run `3f9a1c2`.',
      },
    ];

    expect(parsePreviewLink(comments)?.href).toBe('https://previews.example/open/pv_k7m2');
  },
);
