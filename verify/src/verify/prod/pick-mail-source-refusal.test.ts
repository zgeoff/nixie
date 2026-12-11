import { expect, test } from 'bun:test';
import { pickMailSourceRefusal } from './pick-mail-source-refusal';

test('it passes when the source runs and no read failed since the send', () => {
  const log = [
    '{"time":"2027-03-09T04:00:00.000Z","event":"trigger_source.health","source":"mail","health":"running"}',
    '{"time":"2027-03-09T04:10:00.000Z","event":"mail.host_read_failed","reason":"Fastmail answered with status 503"}',
    '{"time":"2027-03-09T04:20:00.000Z","event":"http.listening","port":8080}',
    'a line that is not JSON',
  ].join('\n');

  expect(pickMailSourceRefusal(log, Date.parse('2027-03-09T04:15:00.000Z'))).toStrictEqual({
    state: { health: 'running', failedReads: 0 },
    refusal: null,
  });
});

test('it fails with each reason of a read that failed since the send', () => {
  const log = [
    '{"time":"2027-03-09T04:00:00.000Z","event":"trigger_source.health","source":"mail","health":"running"}',
    '{"time":"2027-03-09T04:16:00.000Z","event":"mail.host_read_failed","reason":"Fastmail could not be reached: CredentialRefusalError: https://lon-www.fastmailusercontent.com is not an origin this credential may reach"}',
    '{"time":"2027-03-09T04:17:00.000Z","event":"mail.source_failed","failures":1,"error":"JMAPError","message":"Fastmail answered with status 503"}',
  ].join('\n');

  expect(pickMailSourceRefusal(log, Date.parse('2027-03-09T04:15:00.000Z'))).toStrictEqual({
    state: { health: 'running', failedReads: 2 },
    refusal:
      'the mail source failed 2 read(s) since the check mail was sent: Fastmail could not be reached: CredentialRefusalError: https://lon-www.fastmailusercontent.com is not an origin this credential may reach; Fastmail answered with status 503',
  });
});

test.each([
  [
    'unhealthy',
    '{"time":"2027-03-09T04:00:00.000Z","event":"trigger_source.health","source":"mail","health":"unhealthy"}',
  ],
  [
    'no health',
    '{"time":"2027-03-09T04:00:00.000Z","event":"trigger_source.health","source":"gmail","health":"running"}',
  ],
])('it fails when the mail source last reported %s', (health, log) => {
  expect(pickMailSourceRefusal(log, Date.parse('2027-03-09T04:15:00.000Z')).refusal).toBe(
    `the mail source reports ${health} since the container started, not running`,
  );
});
