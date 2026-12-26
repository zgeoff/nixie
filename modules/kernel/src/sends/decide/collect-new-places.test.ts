import { expect, test } from 'bun:test';
import type { JudgedImpact } from '../../types.ts';
import { collectNewPlaces } from './collect-new-places.ts';

type Places = JudgedImpact['contacts'];

interface PlacesRow {
  readonly title: string;
  readonly now: Places;
  readonly approved: Places;
  readonly found: readonly string[];
}

test.each<PlacesRow>([
  {
    title: 'the same places',
    now: [
      { origin: 'https://api.post.example', within: null },
      { origin: 'http://lamp.example', within: '192.168.1.0/24' },
    ],
    approved: [
      { origin: 'http://lamp.example', within: '192.168.1.0/24' },
      { origin: 'https://api.post.example', within: null },
    ],
    found: [],
  },
  {
    title: 'a new origin',
    now: [
      { origin: 'https://api.post.example', within: null },
      { origin: 'https://other.example', within: null },
    ],
    approved: [{ origin: 'https://api.post.example', within: null }],
    found: ['https://other.example'],
  },
  {
    title: 'another range',
    now: [{ origin: 'http://lamp.example', within: '192.168.0.0/16' }],
    approved: [{ origin: 'http://lamp.example', within: '192.168.1.0/24' }],
    found: ['http://lamp.example, at an address in 192.168.0.0/16'],
  },
  {
    title: 'another port',
    now: [{ origin: 'https://api.post.example:8443', within: null }],
    approved: [{ origin: 'https://api.post.example', within: null }],
    found: ['https://api.post.example:8443'],
  },
  {
    title: 'any site after a list',
    now: 'any',
    approved: [{ origin: 'https://api.post.example', within: null }],
    found: ['any site'],
  },
  { title: 'any site twice', now: 'any', approved: 'any', found: [] },
  {
    title: 'a public place after any site',
    now: [{ origin: 'https://api.post.example', within: null }],
    approved: 'any',
    found: [],
  },
  {
    title: 'a place at home after any site',
    now: [{ origin: 'http://lamp.example', within: '192.168.1.0/24' }],
    approved: 'any',
    found: ['http://lamp.example, at an address in 192.168.1.0/24'],
  },
])('it finds what the approval did not cover for $title', (row) => {
  expect(collectNewPlaces(row.now, row.approved)).toStrictEqual(row.found);
});
