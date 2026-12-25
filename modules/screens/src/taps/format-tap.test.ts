import { expect, test } from 'bun:test';
import { formatTap } from './format-tap.ts';

test('it words a tap for the assistant with the instance and the revision that sent it', () => {
  const words = formatTap(
    {
      screen: 'Hallway tablet',
      region: 'main',
      instanceID: 'wdi_7',
      instance: 'Tides one',
      revision: 3,
      name: 'refresh',
      data: '{"day":"today"}',
    },
    'assistant',
  );

  expect(words).toBe(
    'The page Tides one (instance wdi_7, revision 3) on the screen Hallway tablet, in the region main, sent refresh.\nIts data: {"day":"today"}',
  );
});

test('it words a tap for you with no ID', () => {
  const words = formatTap(
    {
      screen: 'Hallway tablet',
      region: 'main',
      instanceID: 'wdi_7',
      instance: 'Tides one',
      revision: 3,
      name: 'refresh',
      data: null,
    },
    'user',
  );

  expect(words).toBe(
    'The page Tides one on the screen Hallway tablet, in the region main, sent refresh.',
  );
});
