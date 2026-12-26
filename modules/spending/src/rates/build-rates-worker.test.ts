import { expect, test } from 'bun:test';
import { createTestPassNetwork } from '@heynixie/kernel/test-utils';
import { startTestDistribution } from '@heynixie/test-distribution';
import { createSpending } from '../create-spending.ts';
import type { DayRates } from '../types.ts';

function setupTest() {
  const net = createTestPassNetwork();
  const logged: string[] = [];

  // What the site says, or null when it fails.
  const site: { rates: DayRates | null } = { rates: null };

  const start = async (startsAt: string) => {
    const ctx = await startTestDistribution(
      () => {
        const spending = createSpending({
          tools: {},
          findPrice: () => Promise.resolve(null),
          readZone: () => Promise.resolve('UTC'),
          show: {
            currency: 'EUR',
            rates: {
              origin: 'https://rates.example.test',
              readRates: async (asked) => {
                await asked.network.fetch('https://rates.example.test/latest', {
                  signal: asked.signal,
                });

                if (site.rates === null) {
                  throw new Error('the site is gone');
                }

                return site.rates;
              },
            },
          },
        });

        return { features: [spending.feature] as const };
      },
      {
        startsAt,
        network: net.network,
        log: (event) => {
          logged.push(event);
        },
      },
    );

    return {
      net,
      logged,
      advanceHours: (hours: number) => ctx.advanceTo(ctx.kernel.clock.now() + hours * 60 * 60_000),
      readShown: async () => {
        const read = await ctx.owner.act('spending.read', {});

        return read.shown;
      },
    };
  };

  return { site, start };
}

test('it reads the rate of the second currency as nixie starts', async () => {
  const fixture = setupTest();

  fixture.site.rates = { dollars: { EUR: '1.084' }, date: '2026-11-03' };

  const ctx = await fixture.start('2026-11-04T10:00:00Z');
  const shown = await ctx.readShown();

  expect(shown).toStrictEqual({
    currency: 'EUR',
    rate: { dollars: '1.084', date: '2026-11-03' },
  });
});

test('it asks the site once a day, and then shows the new rate', async () => {
  const fixture = setupTest();

  fixture.site.rates = { dollars: { EUR: '1.084' }, date: '2026-11-03' };

  const ctx = await fixture.start('2026-11-04T10:00:00Z');

  fixture.site.rates = { dollars: { EUR: '1.1' }, date: '2026-11-04' };

  await ctx.advanceHours(23);

  const sameDay = { asked: ctx.net.requests.length, shown: await ctx.readShown() };

  await ctx.advanceHours(1);

  const nextDay = { asked: ctx.net.requests.length, shown: await ctx.readShown() };

  expect({ sameDay, nextDay }).toStrictEqual({
    sameDay: {
      asked: 1,
      shown: { currency: 'EUR', rate: { dollars: '1.084', date: '2026-11-03' } },
    },
    nextDay: { asked: 2, shown: { currency: 'EUR', rate: { dollars: '1.1', date: '2026-11-04' } } },
  });
});

test('it keeps the last rate when the site fails, logs it, and tries again a day later', async () => {
  const fixture = setupTest();

  fixture.site.rates = { dollars: { EUR: '1.084' }, date: '2026-11-03' };

  const ctx = await fixture.start('2026-11-04T10:00:00Z');

  fixture.site.rates = null;

  await ctx.advanceHours(24);

  const failed = {
    asked: ctx.net.requests.length,
    shown: await ctx.readShown(),
    logged: ctx.logged.filter((event) => event === 'spending.rate_read_failed'),
  };

  await ctx.advanceHours(23);

  const waiting = ctx.net.requests.length;

  await ctx.advanceHours(1);

  expect({ failed, waiting, tried: ctx.net.requests.length }).toStrictEqual({
    failed: {
      asked: 2,
      shown: { currency: 'EUR', rate: { dollars: '1.084', date: '2026-11-03' } },
      logged: ['spending.rate_read_failed'],
    },
    waiting: 2,
    tried: 3,
  });
});

test('it keeps the last rate when the site no longer lists the currency', async () => {
  const fixture = setupTest();

  fixture.site.rates = { dollars: { EUR: '1.084' }, date: '2026-11-03' };

  const ctx = await fixture.start('2026-11-04T10:00:00Z');

  fixture.site.rates = { dollars: { NZD: '0.6' }, date: '2026-11-04' };

  await ctx.advanceHours(24);

  const shown = await ctx.readShown();

  expect(shown).toStrictEqual({
    currency: 'EUR',
    rate: { dollars: '1.084', date: '2026-11-03' },
  });
});
