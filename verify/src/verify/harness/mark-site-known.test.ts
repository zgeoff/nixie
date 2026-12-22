import { expect, test } from 'bun:test';
import { markSiteKnown } from './mark-site-known';

test('it asks the server to mark the site known, and returns the short ID of the entry', async () => {
  const asked: unknown[] = [];

  const place = await markSiteKnown((operation, args) => {
    asked.push([operation, args]);

    return Promise.resolve('k3p9m2x7qa');
  }, 'pages.test');

  expect([place, asked]).toStrictEqual([
    'k3p9m2x7qa',
    [['markPlaceKnown', { domain: 'pages.test' }]],
  ]);
});

test('it fails when the server returns no short ID', async () => {
  await expect(markSiteKnown(() => Promise.resolve(''), 'pages.test')).rejects.toThrow();
});
