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
      '3 read(s) of the mailbox failed since the check mail went, as these lines of the log say: mail.host_read_failed, mail.unreadable',
  });
});

test('it counts a failed read once when nixie logs a failure of the worker beside it', () => {
  const log = [
    '{"time":"2027-03-09T04:00:00.000Z","event":"trigger_source.health","source":"mail","health":"running"}',
    '{"time":"2027-03-09T04:16:00.000Z","event":"mail.host_read_failed","level":"error","failures":1,"reason":"Fastmail answered with status 503"}',
    '{"time":"2027-03-09T04:16:00.001Z","event":"kernel.worker_failed","level":"warn","worker":"mail.poll","error":"Error"}',
  ].join('\n');

  expect(pickMailRefusal(log, Date.parse('2027-03-09T04:15:00.000Z')).state).toStrictEqual({
    health: 'running',
    failedReads: 1,
  });
});

test.each([
  [
    'since the check mail went',
    [
      '{"time":"2027-03-09T04:16:00.000Z","event":"kernel.worker_failed","worker":"mail.poll","error":"Error"}',
      '{"time":"2027-03-09T04:17:00.000Z","event":"kernel.worker_recovered","worker":"mail.poll"}',
    ],
  ],
  [
    'before the check mail went and has not recovered',
    [
      '{"time":"2027-03-09T04:10:00.000Z","event":"kernel.worker_failed","worker":"mail.poll","error":"Error"}',
      '{"time":"2027-03-09T04:16:00.000Z","event":"kernel.worker_recovered","worker":"tasks.runner"}',
    ],
  ],
])('it counts a read that failed inside nixie %s', (_, lines) => {
  const log = [
    '{"time":"2027-03-09T04:00:00.000Z","event":"trigger_source.health","source":"mail","health":"running"}',
    ...lines,
  ].join('\n');

  expect(pickMailRefusal(log, Date.parse('2027-03-09T04:15:00.000Z'))).toStrictEqual({
    state: { health: 'running', failedReads: 1 },
    refusal:
      '1 read(s) of the mailbox failed since the check mail went, as these lines of the log say: kernel.worker_failed',
  });
});

test('it passes over a failure of another worker, and over one that recovered before the check mail', () => {
  const log = [
    '{"time":"2027-03-09T04:00:00.000Z","event":"trigger_source.health","source":"mail","health":"running"}',
    '{"time":"2027-03-09T04:10:00.000Z","event":"kernel.worker_failed","worker":"mail.poll","error":"Error"}',
    '{"time":"2027-03-09T04:11:00.000Z","event":"kernel.worker_recovered","worker":"mail.poll"}',
    '{"time":"2027-03-09T04:16:00.000Z","event":"kernel.worker_failed","worker":"tasks.runner","error":"Error"}',
  ].join('\n');

  expect(pickMailRefusal(log, Date.parse('2027-03-09T04:15:00.000Z'))).toStrictEqual({
    state: { health: 'running', failedReads: 0 },
    refusal: null,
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
