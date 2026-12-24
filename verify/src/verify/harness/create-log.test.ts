import { expect, test } from 'bun:test';
import { createLog } from './create-log.ts';

test('it reads the lines after the place that the last read returned', async () => {
  const log = createLog(0);

  log.add('the kettle is on');

  const first = await log.readAfter({ start: '', after: 0 });

  log.add('the tea is poured');

  const next = await log.readAfter(first);

  expect({ first: first.lines, next: next.lines }).toStrictEqual({
    first: ['the kettle is on'],
    next: ['the tea is poured'],
  });
});

test('it reads from the first line for a place in the log of an earlier start', async () => {
  const log = createLog(0);

  log.add('the kettle is on');
  log.add('the tea is poured');

  const read = await log.readAfter({ start: 'an-earlier-start', after: 1 });

  expect(read.lines).toStrictEqual(['the kettle is on', 'the tea is poured']);
});

test('it waits for the next line when the reader has them all', async () => {
  const log = createLog(4000);
  const reading = log.readAfter({ start: '', after: 0 });

  log.add('the kettle is on');

  const read = await reading;

  expect(read.lines).toStrictEqual(['the kettle is on']);
});
