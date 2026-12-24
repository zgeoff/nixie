import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import type { PlaceLevel } from '../types.ts';
import { collectCoveringTexts } from './collect-covering-texts.ts';
import { parsePlace } from './parse-place.ts';

test.each<[string, PlaceLevel, readonly string[]]>([
  [
    'www.docs.example.org',
    'known',
    ['docs.example.org', '*.www.docs.example.org', '*.docs.example.org', '*.example.org', '*.org'],
  ],
  [
    'cdn.example.org',
    'blocked',
    ['cdn.example.org', '*.cdn.example.org', '*.example.org', 'example.org', '*.org', 'org'],
  ],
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
    ['sam+news@example.org', 'sam@example.org', '@example.org', '@*.example.org', '@*.org'],
  ],
  [
    'sam+news+daily@example.org',
    'blocked',
    [
      'sam+news+daily@example.org',
      'sam+news@example.org',
      'sam@example.org',
      '@example.org',
      '@*.example.org',
      '@*.org',
    ],
  ],
  ['+447700900123', 'blocked', ['+447700900123']],
])(
  '#collectCoveringTexts names each entry that covers %s once it is %s',
  (text, level, expected) => {
    const parsed = parsePlace(text, 'known');

    invariant(parsed.kind === 'place', 'the place reads');

    expect(collectCoveringTexts(parsed.place, level)).toStrictEqual([...expected]);
  },
);
