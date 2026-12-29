import { expect, test } from 'bun:test';
import { createFrankfurterRates } from './create-frankfurter-rates.ts';

function setupTest(answer: () => Response, baseURL = 'https://rates.example.test/v1/') {
  const requests: string[] = [];
  const rates = createFrankfurterRates({ url: baseURL });

  return {
    requests,
    rates,
    read: () =>
      rates.readRates({
        signal: new AbortController().signal,
        network: {
          fetch: (url) => {
            requests.push(url);

            return Promise.resolve(answer());
          },
          connect: () => Promise.reject(new Error('the rates need no socket')),
        },
      }),
  };
}

test('it reads what each currency costs in dollars on the newest day, and asks for all of them at once', async () => {
  const ctx = setupTest(() =>
    Response.json({
      amount: 1,
      base: 'USD',
      date: '2026-11-25',
      rates: { EUR: 0.8, JPY: 160 },
    }),
  );

  const read = await ctx.read();

  expect({ read, requests: ctx.requests, origin: ctx.rates.origin }).toStrictEqual({
    read: { date: '2026-11-25', dollars: { EUR: '1.25', JPY: '0.00625' } },
    requests: ['https://rates.example.test/v1/latest?base=USD'],
    origin: 'https://rates.example.test',
  });
});

test('it keeps the configured query parameters and requests USD from the latest path', async () => {
  const ctx = setupTest(
    () => Response.json({ date: '2026-11-25', rates: { EUR: 0.8 } }),
    'https://rates.example.test/v1/?variant=garden&base=GBP#rates',
  );

  const read = await ctx.read();

  expect({ read, requests: ctx.requests }).toStrictEqual({
    read: { date: '2026-11-25', dollars: { EUR: '1.25' } },
    requests: ['https://rates.example.test/v1/latest?variant=garden&base=USD'],
  });
});

test.each([
  ['a page', () => new Response('<html></html>')],
  ['a day with no currency', () => Response.json({ date: '2026-11-25', rates: {} })],
  ['another shape', () => Response.json({ date: 'today', rates: { EUR: 'one' } })],
  ['an error status', () => Response.json({ message: 'not found' }, { status: 404 })],
])('it gives no rates for %s', async (_name, answer) => {
  const ctx = setupTest(answer);

  const read = await ctx.read();

  expect(read).toBeNull();
});
