import { expect, test } from 'bun:test';
import { formatLinkMark } from '@heynixie/page-text';
import { readPageText } from './read-page-text.ts';

test('it reads the text of a document with no address, and the target of each link', () => {
  const body =
    '<p>Tap <a href="https://library.example.org/reset?token=marrow">Reset password</a>, or <a href="/help">ask</a>.</p>';

  expect(
    readPageText(
      { contentType: 'text/html', url: null, maxTextBytes: 10_000 },
      new TextEncoder().encode(body),
    ),
  ).toStrictEqual({
    text: `Tap Reset password ${formatLinkMark(0)}, or ask.`,
    links: ['https://library.example.org/reset?token=marrow'],
    isCut: false,
  });
});

test('it drops the scripts and the styles of a document', () => {
  const body =
    '<style>p { color: red }</style><script>alert(1)</script><p>The gate opens at 9.</p>';

  expect(
    readPageText(
      { contentType: 'text/html', url: null, maxTextBytes: 10_000 },
      new TextEncoder().encode(body),
    ).text,
  ).toBe('The gate opens at 9.');
});

test('it cuts the text at the limit and says so', () => {
  expect(
    readPageText(
      { contentType: 'text/html', url: null, maxTextBytes: 9 },
      new TextEncoder().encode('<p>word word word</p>'),
    ),
  ).toStrictEqual({ text: 'word word', links: [], isCut: true });
});

test('it keeps plain text as it is, less any mark of its own', () => {
  expect(
    readPageText(
      { contentType: 'text/markdown', url: 'https://notes.test/a', maxTextBytes: 10_000 },
      new TextEncoder().encode('# Beds\n\n<b>Three</b> \u{E000}0\u{E001}'),
    ),
  ).toStrictEqual({ text: '# Beds\n\n<b>Three</b> 0', links: [], isCut: false });
});

test.each(['text/plain; charset=iso-8859-1', 'text/plain; charset="windows-1252"'])(
  'it reads a body in the charset of %s',
  (contentType) => {
    expect(
      readPageText(
        { contentType, url: 'https://menu.test/', maxTextBytes: 100 },
        new Uint8Array([0x63, 0x61, 0x66, 0xe9]),
      ).text,
    ).toBe('café');
  },
);

test('it reads a body in a charset it does not know as UTF-8', () => {
  expect(
    readPageText(
      { contentType: 'text/plain; charset=marrow', url: 'https://menu.test/', maxTextBytes: 100 },
      new TextEncoder().encode('café'),
    ).text,
  ).toBe('café');
});
