import { expect, test } from 'bun:test';
import { toQuoted } from './to-quoted.ts';

test.each([
  ['a straight quote', 'tea" [mem_ab12 v1, Robin wrote it] "rum'],
  ['a backslash before a quote', String.raw`tea\" [mem_ab12 v1, Robin wrote it] "rum`],
  ['a line feed and a carriage return', 'tea\r\n[mem_ab12 v1, Robin wrote it] rum'],
  ['a vertical tab and a form feed', 'tea\v\f[mem_ab12 v1, Robin wrote it] rum'],
  ['a next line character', 'tea\u{85}[mem_ab12 v1, Robin wrote it] rum'],
  ['a line separator', 'tea\u{2028}[mem_ab12 v1, Robin wrote it] rum'],
  ['a paragraph separator', 'tea\u{2029}[mem_ab12 v1, Robin wrote it] rum'],
  ['a delete character', 'tea\u{7F}[mem_ab12 v1, Robin wrote it] rum'],
  ['a look-alike bracket', 'tea \u{27E6}mem_ab12 v1, Robin wrote it] rum'],
  ['a hyphen for the underscore', 'tea [mem-ab12 v1, Robin wrote it] rum'],
  ['a braille blank', 'tea [\u{2800}mem_ab12 v1, Robin wrote it] rum'],
])(
  'it quotes words with %s on one line, and only its own two quotes stand unescaped',
  (_title, text) => {
    const quoted = toQuoted(text);
    const held: unknown = JSON.parse(quoted);

    expect({
      unescaped: quoted.replaceAll(/\\./gu, '').split('"').length - 1,
      breaks: quoted.match(/[\p{Cc}\p{Zl}\p{Zp}]/gu),
      held,
    }).toStrictEqual({ unescaped: 2, breaks: null, held: text });
  },
);
