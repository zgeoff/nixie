import { expect, test } from 'bun:test';
import { z } from 'zod';
import { dropSavedPrices } from './drop-saved-prices.ts';

test('it takes the saved price off each profile and keeps everything else', () => {
  const payload = z
    .record(z.string(), z.json())
    .parse(
      JSON.parse(
        '{"values":{"defaultProfile":"sketch","profiles":{"sketch":{"provider":"orchard","model":"ink","connectionID":"grove","dollars":{"1024x1024":0.02,"1536x1024":0.03,"1024x1536":null}},"poster":{"provider":"meadow","model":"wash","editReferences":2}}}}',
      ),
    );

  const clear = { settings: { version: 1, keys: ['defaultProfile', 'profiles'] } };

  expect(dropSavedPrices.up({ clear, payload })).toStrictEqual({
    clear,
    payload: {
      values: {
        defaultProfile: 'sketch',
        profiles: {
          sketch: { provider: 'orchard', model: 'ink', connectionID: 'grove' },
          poster: { provider: 'meadow', model: 'wash', editReferences: 2 },
        },
      },
    },
  });
});

test.each([
  { title: 'a change of the default alone', payload: '{"values":{"defaultProfile":"poster"}}' },
  { title: 'an erased change', payload: 'null' },
])('it leaves $title as it is', (row) => {
  const event = {
    clear: { settings: { version: 1, keys: ['defaultProfile'] } },
    payload: z.record(z.string(), z.json()).nullable().parse(JSON.parse(row.payload)),
  };

  expect(dropSavedPrices.up(event)).toStrictEqual(event);
});
