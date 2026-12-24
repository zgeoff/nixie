import { expect, test } from 'bun:test';
import { cleanMarkup } from './clean-markup.ts';

test.each([
  [
    '<link rel="preconnect" href="https://weeds.example">',
    '<span rel="preconnect" href="https://weeds.example">',
  ],
  ['<LINK/rel=preconnect>', '<span/rel=preconnect>'],
  ['<iframe\nsrc="x">', '<span\nsrc="x">'],
  ['<svg:LiNk>', '<span>'],
  ['<!-- <embed> -->', '<!-- <span> -->'],
  ['<object><frame></object>', '<span><span></object>'],
])('it turns the blocked tag of %j into a span', (markup, cleaned) => {
  expect(cleanMarkup(markup)).toBe(cleaned);
});

test.each(['<linked>', '<p>link</p>', '< link>', '<b>1 < 2</b>'])(
  'it leaves %j as it is',
  (markup) => {
    expect(cleanMarkup(markup)).toBe(markup);
  },
);
