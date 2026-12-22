import { expect, test } from 'bun:test';
import { parsePlaceFile } from './parse-place-file';

test('it reads a list of sites and mail domains with their names', () => {
  const parsed = parsePlaceFile(
    [
      '- place: "*.library.example.org"',
      '  name: The library',
      '- place: "@example.org"',
      '- place: tickets.example.com',
    ].join('\n'),
  );

  expect(parsed).toStrictEqual({
    status: 'parsed',
    places: [
      {
        key: { kind: 'site', domain: 'library.example.org', subdomains: true },
        name: 'The library',
      },
      {
        key: { kind: 'mail_domain', domain: 'example.org', subdomains: false },
        name: null,
      },
      {
        key: { kind: 'site', domain: 'tickets.example.com', subdomains: false },
        name: null,
      },
    ],
  });
});

test('it reads an empty file as no places', () => {
  expect(parsePlaceFile('')).toStrictEqual({ status: 'parsed', places: [] });
});

test.each([
  ['an address', '- place: sam@example.org\n', 'only a site or a mail domain'],
  ['a phone number', '- place: "+61420000000"\n', 'only a site or a mail domain'],
  ['a key on a whole public suffix', '- place: "*.github.io"\n', 'public suffix'],
  ['a trust field', '- place: example.org\n  trust: read\n', 'trust'],
  ['an unknown field', '- place: example.org\n  why: no\n', 'why'],
  ['the same place twice', '- place: example.org\n- place: www.example.org\n', 'twice'],
])('it refuses the whole file for %s', (_title, text, reason) => {
  const parsed = parsePlaceFile(text);
  const problems = parsed.status === 'refused' ? parsed.problems.join('\n') : '';

  expect(problems).toInclude(reason);
});

test('it refuses a file with one bad line among good ones', () => {
  const parsed = parsePlaceFile('- place: example.org\n- place: not a place\n');

  expect(parsed.status).toBe('refused');
});

test('it refuses text that is not YAML', () => {
  expect(parsePlaceFile('- place: [').status).toBe('refused');
});
