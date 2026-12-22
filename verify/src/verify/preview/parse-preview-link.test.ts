import { expect, test } from 'bun:test';
import { parsePreviewLink } from './parse-preview-link.ts';

test('it reads the link from the preview comment', () => {
  const comments = [
    { author: 'fern-hollow', body: 'Looks good to me.' },
    {
      author: 'zgeoff-preview-bot[bot]',
      body: '<!-- cloud-preview -->\n**Preview:** http://previews.example:8417/octo/garden/12\n\nOpening the link boots it.',
    },
  ];

  expect(parsePreviewLink(comments)?.href).toBe('http://previews.example:8417/octo/garden/12');
});

test('it returns null when no comment holds the preview marker', () => {
  expect(
    parsePreviewLink([
      {
        author: 'zgeoff-preview-bot[bot]',
        body: '**Preview:** http://previews.example:8417/octo/garden/12',
      },
    ]),
  ).toBeNull();
});

test.each([['fern-hollow'], ['zgeoff-preview-bot'], [null]])(
  'it ignores a later preview comment from the author %p',
  (author) => {
    const comments = [
      {
        author: 'zgeoff-preview-bot[bot]',
        body: '<!-- cloud-preview -->\n**Preview:** http://previews.example:8417/octo/garden/12',
      },
      { author, body: '<!-- cloud-preview -->\n**Preview:** http://other.example/octo/garden/12' },
    ];

    expect(parsePreviewLink(comments)?.href).toBe('http://previews.example:8417/octo/garden/12');
  },
);
