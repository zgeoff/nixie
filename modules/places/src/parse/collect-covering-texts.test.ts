import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import type { PlaceLevel } from '../types.ts';
import { collectCoveringTexts } from './collect-covering-texts.ts';
import { parseReachedPlace } from './parse-reached-place.ts';

test.each<[string, PlaceLevel, readonly string[]]>([
  ['cdn.example.org', 'known', ['cdn.example.org', '*.cdn.example.org', '*.example.org', '*.org']],
  [
    'cdn.example.org',
    'blocked',
    ['cdn.example.org', '*.cdn.example.org', 'example.org', '*.example.org', '*.org'],
  ],
  ['shop.co.uk', 'blocked', ['shop.co.uk', '*.shop.co.uk', '*.co.uk', '*.uk']],
  ['co.uk', 'blocked', ['co.uk', '*.co.uk', '*.uk']],
  [
    'sam+news@mail.example.org',
    'known',
    [
      'sam+news@mail.example.org',
      '@mail.example.org',
      '@*.mail.example.org',
      '@*.example.org',
      '@*.org',
    ],
  ],
  [
    'sam+news@example.org',
    'blocked',
    ['sam+news@example.org', '@example.org', '@*.example.org', '@*.org'],
  ],
  ['+447700900123', 'blocked', ['+447700900123']],
])(
  '#collectCoveringTexts names each entry that covers %s once it is %s',
  (text, level, expected) => {
    const place = parseReachedPlace(text);

    invariant(place, 'the place reads');

    expect(collectCoveringTexts(place, level)).toStrictEqual([...expected]);
  },
);
