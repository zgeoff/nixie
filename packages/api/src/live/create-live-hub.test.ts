import { expect, test } from 'bun:test';
import { createLiveHub } from './create-live-hub.ts';

test('it queues a delta only for a stream that asked for deltas', () => {
  const hub = createLiveHub();
  const plain = hub.subscribe(false, 'session-1');
  const withDeltas = hub.subscribe(true, 'session-1');

  hub.send({ kind: 'delta', turnID: 't-1', text: 'Hel' });
  hub.send({ kind: 'turn-ended', turnID: 't-1', outcome: 'finished' });

  expect({ plain: plain.take(), withDeltas: withDeltas.take() }).toStrictEqual({
    plain: [{ kind: 'turn-ended', turnID: 't-1', outcome: 'finished' }],
    withDeltas: [
      { kind: 'delta', turnID: 't-1', text: 'Hel' },
      { kind: 'turn-ended', turnID: 't-1', outcome: 'finished' },
    ],
  });
});

test('it ends only the streams of the session it is told ended', () => {
  const hub = createLiveHub();
  const phone = hub.subscribe(false, 'session-phone');
  const laptop = hub.subscribe(false, 'session-laptop');

  hub.endSession('session-phone');

  expect([phone.isEnded(), laptop.isEnded()]).toStrictEqual([true, false]);
});
