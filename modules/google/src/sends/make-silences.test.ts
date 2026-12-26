import { expect, test } from 'bun:test';
import { SendRefusedError } from '@heynixie/kernel';
import { makeSilences } from './make-silences.ts';

test('it has a change go again after one silence, and asks you after the next', () => {
  const silences = makeSilences();
  const answers = [silences.pickAnswer('send-1.1', 1), silences.pickAnswer('send-1.1', 2)];

  expect(answers).toStrictEqual(['missing', 'unknown']);
});

test('it counts a try that Google limited as no silence, also once the send has another key', () => {
  const silences = makeSilences();

  const limited = new SendRefusedError('Google is busy.', { changed: 'nothing', canClear: true });

  silences.addFailure('send-1.1', limited);

  const first = silences.pickAnswer('send-1.1.1', 2);

  silences.addFailure('send-1.1.1', limited);

  expect([first, silences.pickAnswer('send-1.1.2', 4)]).toStrictEqual(['missing', 'unknown']);
});

test('it counts a failure that says nothing of what Google did as a silence', () => {
  const silences = makeSilences();

  silences.addFailure('send-1.1', new Error('no answer'));

  expect(silences.pickAnswer('send-1.1', 2)).toBe('unknown');
});

test('it asks you when it knows nothing of the tries before, as after a restart', () => {
  const silences = makeSilences();

  expect(silences.pickAnswer('send-1.1', 2)).toBe('unknown');
});

test('it asks you after the last try, so the change never ends as one that failed', () => {
  const silences = makeSilences();

  const limited = new SendRefusedError('Google is busy.', { changed: 'nothing', canClear: true });

  silences.addFailure('send-1.1', limited);
  silences.addFailure('send-1.1.1', limited);
  silences.addFailure('send-1.1.2', limited);
  silences.addFailure('send-1.1.3', limited);

  expect(silences.pickAnswer('send-1.1.4', 5)).toBe('unknown');
});
