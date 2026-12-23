import { expect, test } from 'bun:test';
import { manualClock } from '../test-utils/manual-clock.ts';
import { createRefusedPlaces } from './create-refused-places.ts';

function setupTest() {
  return createRefusedPlaces({
    now: manualClock(5000).now,
    scrubText: (text) => text.replaceAll('turnip-7', '[cut]'),
  });
}

test('it lists the place of each work apart, with the secrets cut from the reason', () => {
  const refused = setupTest();
  const place = { origin: 'https://mail.example', within: null };

  refused.add({ feature: 'mail', work: 'secrets.renew' }, place, 'no rule for turnip-7');
  refused.add({ feature: 'calls', work: 'secrets.renew' }, place, 'denied');
  refused.clear({ feature: 'calls', work: 'secrets.renew' }, place);

  expect(refused.list()).toStrictEqual([
    {
      work: 'secrets.renew',
      origin: 'https://mail.example',
      reason: 'no rule for [cut]',
      sinceMs: 5000,
    },
  ]);
});

test('it keeps the places of another feature when one names its own afresh', () => {
  const refused = setupTest();
  const place = { origin: 'https://mail.example', within: null };

  refused.add({ feature: 'mail', work: 'secrets.renew' }, place, 'denied');

  const release = refused.keepNamed({ feature: 'calls', work: 'secrets.renew' }, []);

  release();

  expect(refused.list()).toBeArrayOfSize(1);
});
