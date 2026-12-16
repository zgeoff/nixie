import { expect, test } from 'bun:test';
import { parseContentFields } from './parse-content-fields.ts';

test.each([
  {
    name: 'an ISO time with an offset',
    input: { until: '2031-06-01T00:00:00+01:00' },
    untilMs: Date.parse('2031-05-31T23:00:00.000Z'),
  },
  { name: 'a null until, which clears the end', input: { until: null }, untilMs: null },
  { name: 'an untilMs', input: { untilMs: 1_950_000_000_000 }, untilMs: 1_950_000_000_000 },
])('it reads the end time from $name', (row) => {
  expect(parseContentFields(row.input)).toStrictEqual({
    kind: 'valid',
    input: { untilMs: row.untilMs },
  });
});

test.each([
  { name: 'a time with no offset', input: { until: '2031-06-01T00:00:00' } },
  { name: 'a date alone', input: { until: '2031-06-01' } },
  { name: 'an untilMs that is not a whole number', input: { untilMs: 1.5 } },
])('it refuses $name, saying what to send', (row) => {
  expect(parseContentFields(row.input)).toMatchObject({
    kind: 'invalid',
    issue: expect.stringContaining('set until'),
  });
});
