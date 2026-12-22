import { expect, test } from 'bun:test';
import { parseProposedPlaces } from './parse-proposed-places';

interface RefusedCase {
  readonly title: string;
  readonly place: string;
  readonly trust: string;
}

test('#parseProposedPlaces reads each place in words with its level and reason', () => {
  const parsed = parseProposedPlaces({
    places: [
      { place: 'tickets.example.com', trust: 'known', why: 'You book here every week.' },
      { place: '*.library.example.org', trust: 'blocked', why: 'Your library sells your data.' },
    ],
  });

  expect(parsed).toStrictEqual({
    status: 'ok',
    places: [
      {
        key: { kind: 'site', domain: 'tickets.example.com', subdomains: false },
        trust: 'known',
        why: 'You book here every week.',
        words: 'tickets.example.com',
      },
      {
        key: { kind: 'site', domain: 'library.example.org', subdomains: true },
        trust: 'blocked',
        why: 'Your library sells your data.',
        words: 'library.example.org and every subdomain',
      },
    ],
  });
});

test.each<RefusedCase>([
  { title: 'a key on a whole public suffix', place: '*.github.io', trust: 'known' },
  { title: 'text that is no place', place: 'not a place', trust: 'known' },
  { title: 'a read level of an older release', place: 'library.example.org', trust: 'read' },
  { title: 'an act level of an older release', place: 'library.example.org', trust: 'act' },
])('#parseProposedPlaces refuses $title', (row) => {
  const parsed = parseProposedPlaces({
    places: [{ place: row.place, trust: row.trust, why: 'A reason.' }],
  });

  expect(parsed.status).toBe('refused');
});

test('#parseProposedPlaces refuses a list that holds no place', () => {
  expect(parseProposedPlaces({ places: [] })).toStrictEqual({
    status: 'refused',
    message: 'propose at least one place',
  });
});
