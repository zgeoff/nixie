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
  ['<<link rel="icon">', '<<span rel="icon">'],
  ['5<3<link rel="icon">', '5<3<span rel="icon">'],
  ['<1<iframe srcdoc="x">', '<1<span srcdoc="x">'],
])('it turns the blocked tag of %j into a span', (markup, cleaned) => {
  expect(cleanMarkup(markup)).toBe(cleaned);
});

test.each(['<linked>', '<p>link</p>', '< link>', '<b>1 < 2</b>'])(
  'it leaves %j as it is',
  (markup) => {
    expect(cleanMarkup(markup)).toBe(markup);
  },
);
