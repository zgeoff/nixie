import { expect, test } from 'bun:test';
import { pickMailRefusal } from './pick-mail-refusal.ts';

test('it passes when nixie reads the mailbox and each failure is older than the check mail', () => {
  const log = [
    '{"time":"2027-03-09T04:00:00.000Z","event":"trigger_source.health","source":"mail","health":"running"}',
    '{"time":"2027-03-09T04:10:00.000Z","event":"mail.host_read_failed","level":"error","failures":1,"reason":"Fastmail answered with status 503"}',
    '{"time":"2027-03-09T04:12:00.000Z","event":"mail.unreadable","level":"error","hostID":"M1"}',
    '{"time":"2027-03-09T04:20:00.000Z","event":"nixie.running"}',
    'a line that is not JSON',
    '',
  ].join('\n');

  expect(pickMailRefusal(log, Date.parse('2027-03-09T04:15:00.000Z'))).toStrictEqual({
    state: { health: 'running', failedReads: 0 },
    refusal: null,
  });
});

test('it counts each failed read and each mail that nixie could not read, and quotes no reason', () => {
  const log = [
    '{"time":"2027-03-09T04:00:00.000Z","event":"trigger_source.health","source":"mail","health":"running"}',
    '{"time":"2027-03-09T04:15:00.000Z","event":"mail.host_read_failed","level":"error","failures":1,"reason":"no room for the mail of sam@seeds.example"}',
    '{"time":"2027-03-09T04:16:00.000Z","event":"mail.host_read_failed","level":"error","failures":2,"reason":"no room for the mail of sam@seeds.example"}',
    '{"time":"2027-03-09T04:17:00.000Z","event":"mail.unreadable","level":"error","hostID":"M1"}',
  ].join('\n');

  expect(pickMailRefusal(log, Date.parse('2027-03-09T04:15:00.000Z'))).toStrictEqual({
    state: { health: 'running', failedReads: 3 },
    refusal:
      'nixie logged 3 failed read(s) of the mailbox since the check mail went: mail.host_read_failed, mail.unreadable',
  });
});

test.each([
  [
    'unhealthy',
    '{"time":"2027-03-09T04:00:00.000Z","event":"trigger_source.health","source":"mail","health":"running"}\n{"time":"2027-03-09T04:05:00.000Z","event":"trigger_source.health","source":"mail","health":"unhealthy"}',
  ],
  [
    'stopped',
    '{"time":"2027-03-09T04:00:00.000Z","event":"trigger_source.health","source":"mail","health":"running"}\n{"time":"2027-03-09T04:05:00.000Z","event":"trigger_source.health","source":"mail","health":"stopped"}',
  ],
  [
    'no health',
    '{"time":"2027-03-09T04:00:00.000Z","event":"trigger_source.health","source":"other","health":"running"}',
  ],
  ['no health', ''],
])('it fails when the mailbox last reported %s', (health, log) => {
  expect(pickMailRefusal(log, Date.parse('2027-03-09T04:15:00.000Z')).refusal).toBe(
    `the mailbox reports ${health} since the container started, not running`,
  );
});
