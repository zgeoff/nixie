import { expect, test } from 'bun:test';
import { collectMailLinks } from './collect-mail-links.ts';

test('it marks each address, and leaves out the punctuation that ends a sentence', () => {
  const read = collectMailLinks(
    'Open https://a.example/x?t=1. Or (https://b.example/y), then https://a.example/x?t=1',
  );

  expect(read).toStrictEqual({
    text: 'Open \u{E000}0\u{E001}. Or (\u{E000}1\u{E001}), then \u{E000}0\u{E001}',
    links: ['https://a.example/x?t=1', 'https://b.example/y'],
  });
});

test('it takes an address that stands alone on its line whole', () => {
  const read = collectMailLinks('Reset it:\n  https://a.example/reset?token=ab.\nBye');

  expect(read.links).toStrictEqual(['https://a.example/reset?token=ab.']);
});

test('it keeps a mail from writing a mark of its own', () => {
  const read = collectMailLinks('\u{E000}0\u{E001} https://a.example/x');

  expect(read).toStrictEqual({
    text: '0 \u{E000}0\u{E001}',
    links: ['https://a.example/x'],
  });
});
