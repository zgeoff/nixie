import { expect, test } from 'bun:test';
import { collectDownParts } from './collect-down-parts.ts';

test('it takes each part from its last line, and leaves out one that came back', () => {
  const logText = [
    '{"time":"2026-11-15T01:00:00.000Z","event":"nixie.running"}',
    '{"event":"health.part_unready","level":"warn","part":"models","reason":"no model answers"}',
    '{"event":"health.part_unready","level":"warn","part":"disk","reason":"the disk is full"}',
    '{"event":"health.part_ready","part":"models"}',
    '{"event":"health.part_unready","level":"warn","part":"disk","reason":"the disk is nearly full"}',
    'a line that is not JSON',
    '',
  ].join('\n');

  expect(collectDownParts(logText)).toStrictEqual([
    { part: 'disk', reason: 'the disk is nearly full' },
  ]);
});

test('it finds nothing down in a log that names no part', () => {
  expect(collectDownParts('{"event":"nixie.running"}\n')).toStrictEqual([]);
});
