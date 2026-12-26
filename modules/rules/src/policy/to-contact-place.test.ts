import { expect, test } from 'bun:test';
import { toContactPlace } from './to-contact-place.ts';

test.each([
  [
    { origin: 'https://post.example', within: null },
    { kind: 'host', id: 'post.example' },
  ],
  [
    { origin: 'https://post.example:8443', within: null },
    { kind: 'origin', id: 'https://post.example:8443' },
  ],
  [
    { origin: 'http://post.example', within: null },
    { kind: 'origin', id: 'http://post.example' },
  ],
  [
    { origin: 'https://post.example', within: '192.168.1.0/24' },
    { kind: 'origin', id: 'https://post.example', within: '192.168.1.0/24' },
  ],
])('it names the contact %j as %j', (contact, place) => {
  expect(toContactPlace(contact)).toStrictEqual(place);
});
