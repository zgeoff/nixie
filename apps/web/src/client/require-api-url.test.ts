import { expect, test } from 'bun:test';
import { requireAPIURL } from './require-api-url';

function setupTest() {
  return {
    readFrom: (apiURL: string) => (name: string) => (name === 'NIXIE_API_URL' ? apiURL : undefined),
  };
}

test('it trims the slashes at the end of the path', () => {
  const ctx = setupTest();

  expect(requireAPIURL(ctx.readFrom('https://nixie.example.test/prefix//'))).toBe(
    'https://nixie.example.test/prefix',
  );
});

test('it keeps a slash at the end of the query', () => {
  const ctx = setupTest();

  expect(requireAPIURL(ctx.readFrom('https://nixie.example.test/prefix?folder=one/'))).toBe(
    'https://nixie.example.test/prefix?folder=one/',
  );
});

test('it trims the path before the query and keeps the fragment whole', () => {
  const ctx = setupTest();

  expect(requireAPIURL(ctx.readFrom('https://nixie.example.test/prefix/?folder=one/#part/'))).toBe(
    'https://nixie.example.test/prefix?folder=one/#part/',
  );
});

test('it refuses an empty URL', () => {
  const ctx = setupTest();

  expect(() => requireAPIURL(ctx.readFrom(''))).toThrow('NIXIE_API_URL must name');
});

test('it refuses a URL that the environment lacks', () => {
  expect(() => requireAPIURL((name) => new Map<string, string>().get(name))).toThrow(
    'NIXIE_API_URL must name',
  );
});

test('it reads the URL from the environment it is given', () => {
  const read: string[] = [];

  requireAPIURL((name) => {
    read.push(name);

    return 'https://nixie.example.test';
  });

  expect(read).toStrictEqual(['NIXIE_API_URL']);
});
