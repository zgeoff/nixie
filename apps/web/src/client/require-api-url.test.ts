import { expect, onTestFinished, test } from 'bun:test';
import { requireAPIURL } from './require-api-url';

function setupTest(apiURL: string) {
  const before = process.env['NIXIE_API_URL'];

  process.env['NIXIE_API_URL'] = apiURL;

  onTestFinished(() => {
    if (before === undefined) {
      delete process.env['NIXIE_API_URL'];
    } else {
      process.env['NIXIE_API_URL'] = before;
    }
  });
}

test('it trims the slashes at the end of the path', () => {
  setupTest('https://nixie.example.test/prefix//');

  expect(requireAPIURL()).toBe('https://nixie.example.test/prefix');
});

test('it keeps a slash at the end of the query', () => {
  setupTest('https://nixie.example.test/prefix?folder=one/');

  expect(requireAPIURL()).toBe('https://nixie.example.test/prefix?folder=one/');
});

test('it trims the path before the query and keeps the fragment whole', () => {
  setupTest('https://nixie.example.test/prefix/?folder=one/#part/');

  expect(requireAPIURL()).toBe('https://nixie.example.test/prefix?folder=one/#part/');
});

test('it refuses an empty URL', () => {
  setupTest('');

  expect(() => requireAPIURL()).toThrow('NIXIE_API_URL must name');
});
