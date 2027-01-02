import { expect, test } from 'bun:test';
import { manualClock } from '../test-utils/manual-clock.ts';
import { createRefusedPlaces } from './create-refused-places.ts';

function setupTest() {
  const clock = manualClock(5000);

  const refused = createRefusedPlaces({
    now: clock.now,
    scrubText: (text) => text.replaceAll('turnip-7', '[cut]'),
  });

  return { ...refused, clock };
}

test('it lists the place of each feature apart, with the secrets cut from the reason', () => {
  const ctx = setupTest();
  const place = { origin: 'https://mail.example', within: null };

  ctx.open({ feature: 'mail', work: 'secrets.renew' }, [place]).add(place, 'no rule for turnip-7');

  const calls = ctx.open({ feature: 'calls', work: 'secrets.renew' }, [place]);

  calls.add(place, 'denied');
  calls.clear(place);

  expect(ctx.list()).toStrictEqual([
    {
      work: 'secrets.renew',
      origin: 'https://mail.example',
      reason: 'no rule for [cut]',
      sinceMs: 5000,
    },
  ]);
});

test('it keeps a place that one opening is refused while another reaches it', () => {
  const ctx = setupTest();
  const place = { origin: 'https://mail.example', within: null };
  const by = { feature: 'mail', work: 'mail.step' } as const;

  ctx.open(by, [place]).add(place, 'nothing covers it');
  ctx.open(by, [place]).clear(place);

  expect(ctx.list()).toBeArrayOfSize(1);
});

test('it keeps what an ended opening was refused until the work names its places again', () => {
  const ctx = setupTest();
  const north = { origin: 'https://north.example', within: null };
  const south = { origin: 'https://south.example', within: null };
  const by = { feature: 'mail', work: 'mail.poll' } as const;
  const first = ctx.open(by, [north, south]);

  first.add(north, 'denied');
  first.add(south, 'denied');
  first.end();

  const ended = ctx.list();

  ctx.clock.advance(1000);
  ctx.open(by, [south]).add(south, 'denied again');

  expect({ ended: ended.length, now: ctx.list() }).toStrictEqual({
    ended: 2,
    now: [
      {
        work: 'mail.poll',
        origin: 'https://south.example',
        reason: 'denied again',
        sinceMs: 5000,
      },
    ],
  });
});

test('it ignores a late request from stopped work without losing a current refusal', () => {
  const ctx = setupTest();
  const place = { origin: 'https://mail.example', within: null };
  const by = { feature: 'mail', work: 'mail.step' } as const;
  const subjects = [{ type: 'mail.box', id: 'garden' }];
  const current = ctx.open(by, [place], { subjects, stopped: new AbortController().signal });

  current.add(place, 'still denied');
  current.end();

  const late = ctx.open(by, [place], { subjects, stopped: AbortSignal.abort() });

  late.add(place, 'stopped');
  late.end();

  expect(ctx.list()).toMatchObject([{ reason: 'still denied' }]);
});
