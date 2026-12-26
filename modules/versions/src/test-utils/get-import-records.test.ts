import { expect, test } from 'bun:test';
import { getImportRecords } from './get-import-records.ts';

test('it returns the records of a build that succeeded', () => {
  expect(getImportRecords({ kind: 'records', records: [] })).toStrictEqual([]);
});

test('it throws for a build that failed, naming the event', () => {
  expect(() =>
    getImportRecords({ kind: 'invalid', eventID: 'event-source-1', detail: 'bad body' }),
  ).toThrowWithMessage(Error, /event-source-1/u);
});
