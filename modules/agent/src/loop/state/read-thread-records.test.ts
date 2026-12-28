import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startGarden } from '../test-utils/start-garden.ts';

test('it gives the same records from what an earlier read gave, with what came since, after a message is forgotten', async () => {
  const garden = await startGarden();

  garden.script({ text: 'Hello.' }, { text: 'Green tea.' });

  const hi = await garden.say('Hi.');

  await garden.settle();

  const known = await garden.readRecords();

  await garden.say('Which tea?');
  await garden.settle();
  await garden.forget(hi);

  const whole = await garden.readRecords();
  const read = await garden.readRecords('bed', known);

  expect(read).toStrictEqual(whole);

  expect(read.slice(0, known.length).map((record) => record.erased)).toStrictEqual(
    known.map((record) => record.erased),
  );
});

test('it takes each record it knows as it was, and reads only what came since', async () => {
  const garden = await startGarden();

  garden.script({ text: 'Hello.' }, { text: 'Green tea.' });

  await garden.say('Hi.');
  await garden.settle();

  const [first, ...rest] = await garden.readRecords();

  invariant(first, 'the garden heard a message');

  const known = [{ ...first, atMs: 7 }, ...rest];

  await garden.say('Which tea?');
  await garden.settle();

  const whole = await garden.readRecords();
  const read = await garden.readRecords('bed', known);

  expect(read).toStrictEqual([...known, ...whole.slice(known.length)]);
});

test('it reads the whole thread when nothing is known of it', async () => {
  const garden = await startGarden();

  garden.script({ text: 'Hello.' });

  await garden.say('Hi.');
  await garden.settle();

  const read = await garden.readRecords();

  expect(read.map((record) => record.kind)).toStrictEqual([
    'news',
    'input',
    'opened',
    'context',
    'request-started',
    'message',
    'turn-ended',
  ]);
});
